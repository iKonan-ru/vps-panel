import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ssh2 from 'ssh2';

// ssh2 - CommonJS, именованные импорты в ESM не работают.
const { Client, utils } = ssh2;

/**
 * SSH нужен панели ровно для одного: зайти на сервер и поставить агента.
 * Ключ панели лежит в DATA_DIR/panel_ssh_ed25519 и создаётся при первом обращении.
 */
interface PanelKey {
  privateKey: string;
  publicKey: string;
}

export function loadPanelKey(dataDir: string): PanelKey {
  const priv = join(dataDir, 'panel_ssh_ed25519');
  const pub = `${priv}.pub`;
  if (!existsSync(priv)) {
    mkdirSync(dataDir, { recursive: true });
    const kp = utils.generateKeyPairSync('ed25519', { comment: 'vps-panel' });
    writeFileSync(priv, kp.private, { mode: 0o600 });
    writeFileSync(pub, `${kp.public}\n`, { mode: 0o644 });
    chmodSync(priv, 0o600);
  }
  return { privateKey: readFileSync(priv, 'utf8'), publicKey: readFileSync(pub, 'utf8').trim() };
}

/** Отпечаток открытого ключа как у ssh-keygen -l: sha256 от тела ключа, base64 без "=". */
export function keyFingerprint(publicKey: string): string {
  const blob = publicKey.split(/\s+/)[1] ?? '';
  return `SHA256:${createHash('sha256').update(Buffer.from(blob, 'base64')).digest('base64').replace(/=+$/, '')}`;
}

type SshAuth = { mode: 'password'; password: string } | { mode: 'key'; privateKey: string };

/** Строка в одинарных кавычках для sh. */
export const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * Команда от root для входа под другим пользователем: через sudo. С паролем - sudo -S берёт тот же
 * пароль из stdin (без приглашения в выводе), с ключом - sudo -n, нужен sudo без пароля.
 */
export function asRoot(
  user: string,
  auth: { mode: 'password'; password: string } | { mode: 'key' },
  command: string,
): { command: string; input?: string } {
  if (user === 'root') return { command };
  return auth.mode === 'password'
    ? { command: `sudo -S -p '' sh -c ${shellQuote(command)}`, input: `${auth.password}\n` }
    : { command: `sudo -n sh -c ${shellQuote(command)}` };
}

interface SshTarget {
  host: string;
  port: number;
  /** Пользователь SSH; по умолчанию root. */
  user?: string;
  auth: SshAuth;
  /** Известный отпечаток хоста; пустая строка - первое подключение (запоминаем). */
  knownFingerprint: string;
  /** Ключи, прочитанные агентом по защищённому каналу перед полной очисткой. */
  fingerprints?: string[];
}

export class HostKeyMismatch extends Error {
  constructor(
    public expected: string,
    public actual: string,
  ) {
    super(
      `Ключ SSH сервера изменился: ожидался ${expected}, получен ${actual}. Если сервер переустановлен, нужно сбросить отпечаток кнопкой "Сбросить отпечаток SSH" и повторить установку. Если нет, сбрасывать нельзя: на этом адресе может отвечать чужой сервер.`,
    );
  }
}

function fingerprint(key: Buffer): string {
  return `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

/**
 * Выполняет команду (по умолчанию под root), стримит вывод. Возвращает код выхода и
 * отпечаток хоста (чтобы вызывающий мог его сохранить).
 */
export async function sshRun(
  target: SshTarget,
  command: string,
  onOutput: (chunk: string) => void,
  timeoutMs = 10 * 60_000,
  input?: string,
): Promise<{ exitCode: number; fingerprint: string }> {
  const conn = new Client();
  let seen = '';
  const auth =
    target.auth.mode === 'password'
      ? { password: target.auth.password }
      : { privateKey: target.auth.privateKey };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      conn.end();
      reject(new Error('SSH: превышено время ожидания'));
    }, timeoutMs);
    const done = (fn: () => void) => {
      clearTimeout(timer);
      fn();
    };
    conn
      .on('ready', () => {
        conn.exec(command, { pty: false }, (err, stream) => {
          if (err) return done(() => reject(err));
          stream.on('data', (d: Buffer) => onOutput(d.toString()));
          stream.stderr.on('data', (d: Buffer) => onOutput(d.toString()));
          stream.on('close', (code: number | null) => {
            conn.end();
            done(() => resolve({ exitCode: code ?? 1, fingerprint: seen }));
          });
          if (input !== undefined) stream.end(input);
        });
      })
      .on('error', (e: Error & { level?: string }) => {
        // ключ хоста не тот: ssh2 сам отвечает "Host denied (verification failed)" - объясняем
        if (target.knownFingerprint && seen && seen !== target.knownFingerprint)
          return done(() => reject(new HostKeyMismatch(target.knownFingerprint, seen)));
        if (target.fingerprints && seen && !target.fingerprints.includes(seen))
          return done(() =>
            reject(new Error('SSH: ключ хоста не совпадает с ключами, полученными от агента')),
          );
        const msg =
          e.level === 'client-authentication'
            ? 'SSH: сервер не принял пароль или ключ'
            : e.level === 'client-timeout'
              ? 'SSH: сервер не отвечает'
              : `SSH: ${e.message}`;
        done(() => reject(new Error(msg)));
      })
      .connect({
        host: target.host,
        port: target.port,
        username: target.user ?? 'root',
        readyTimeout: 20_000,
        keepaliveInterval: 15_000,
        hostVerifier: (key: Buffer) => {
          seen = fingerprint(key);
          // бросать из verifier нельзя: false, а причину объясняет обработчик error выше
          return (
            (!target.knownFingerprint || target.knownFingerprint === seen) &&
            (!target.fingerprints || target.fingerprints.includes(seen))
          );
        },
        ...auth,
      });
  });
}
