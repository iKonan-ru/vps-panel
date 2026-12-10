import { createHash, randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { AgentRegistry } from '../agents/registry.js';
import type { Env } from '../config.js';
import type { Db } from '../db/index.js';
import { backups, servers } from '../db/schema.js';
import { backupSnapshot } from './backup-setup.js';
import { newId } from './ids.js';

/** Предел архива копии: загрузка - поток, bodyLimit Fastify его не ограничивает. */
export const MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024;

/** Кусок архива за один backup.read: сообщение агента остаётся небольшим. */
const PULL_CHUNK = 512 * 1024;

/** Ссылка скачивания архива для агента живёт столько и срабатывает один раз. */
const LINK_TTL_MS = 30 * 60_000;

/** Загрузка архива агентом: одноразовый токен; busy - загрузка началась, sha256 - принято. */
interface BackupUpload {
  backupId: string;
  serverId: string;
  expires: number;
  busy?: boolean;
  sha256?: string;
}

/**
 * Восстановление резервной копии сервера на любой сервер: одноразовая ссылка для агента и
 * backup.restore со стримом. Общее для маршрута "Восстановить" и настройки сервера.
 */
export class BackupRestorer {
  /** used - ссылку уже скачали: агент скачивает архив один раз. */
  private links = new Map<string, { backupId: string; expires: number; used?: boolean }>();
  /** Токены загрузки архивов агентами (создание копии). */
  private uploads = new Map<string, BackupUpload>();

  constructor(
    private db: Db,
    private env: Env,
    private registry: AgentRegistry,
  ) {}

  /** Архив копии в DATA_DIR/backups. */
  file(id: string) {
    return join(this.env.DATA_DIR, 'backups', `${id}.tar.gz`);
  }

  private sweep() {
    const now = Date.now();
    for (const [k, v] of this.links) if (v.expires < now) this.links.delete(k);
    for (const [k, v] of this.uploads) if (v.expires < now) this.uploads.delete(k);
  }

  /** Загрузка по токену агента (маршрут приёма архива); недействительна - undefined. */
  upload(token: string): BackupUpload | undefined {
    this.sweep();
    return this.uploads.get(token);
  }

  /**
   * Создать копию: агент архивирует сервисы и загружает архив в панель по одноразовому токену,
   * в manifest.json - состав сервисов (по нему настройка ставит те же сервисы на другой
   * сервер). Итог - id копии; ошибка - исключение, оборванный архив не остаётся.
   */
  async create(
    serverId: string,
    components: string[],
    onStream: (channel: string, chunk: string) => void,
    /** id копии заранее: маршрут отдаёт его сразу, а архив ещё создаётся. */
    backupId: string = newId(),
    /** auto - копия по расписанию: сверх числа "хранить" такие удаляются. */
    opts: { auto?: boolean } = {},
  ): Promise<string> {
    if (!this.registry.isOnline(serverId))
      throw Object.assign(new Error('сервер не в сети'), { statusCode: 409 });
    const row = this.db
      .select({ name: servers.name })
      .from(servers)
      .where(eq(servers.id, serverId))
      .get();
    if (!row) throw Object.assign(new Error('сервер не найден'), { statusCode: 404 });
    this.sweep();
    const token = randomBytes(24).toString('base64url');
    // что стоит на сервере: агент кладёт это в manifest.json архива - скачанный файл
    // разворачивается на чистый сервер и без панели, в которой его делали
    const setup = await backupSnapshot(this.db, this.registry, serverId).catch(() => null);
    // агент умеет отдать архив по своему каналу - так и забираем: канал уже открыт, а новое
    // соединение с сервера до панели может не пройти (адрес сервера заблокирован)
    const viaChannel = this.registry.supports(serverId, 'backup.read');
    if (!viaChannel)
      this.uploads.set(token, { backupId, serverId, expires: Date.now() + LINK_TTL_MS });
    const f = this.file(backupId);
    try {
      const man = await this.registry.request<{
        sha256: string;
        archiveSize: number;
        hostname: string;
        components: unknown[];
      }>(
        serverId,
        'backup.create',
        {
          components,
          ...(viaChannel
            ? { hold: token }
            : {
                uploadUrl: `${this.env.PANEL_PUBLIC_URL}/api/agent/backups/upload/${token}`,
                token,
              }),
          ...(setup ? { setup } : {}),
        },
        { timeoutMs: 20 * 60_000, onStream },
      );
      if (viaChannel) {
        onStream('log', '== передача в панель\n');
        const got = await this.pull(serverId, token, f).finally(() =>
          this.registry.request(serverId, 'backup.drop', { id: token }).catch(() => {}),
        );
        if (got !== man.sha256)
          throw new Error('архив пришёл повреждённым: контрольная сумма не совпала');
        onStream('log', '== получено\n');
      } else {
        const got = this.uploads.get(token)?.sha256;
        if (!got || !existsSync(f)) throw new Error('архив не дошёл до панели');
        if (got !== man.sha256)
          throw new Error('архив пришёл повреждённым: контрольная сумма не совпала');
      }
      this.db
        .insert(backups)
        .values({
          id: backupId,
          serverId,
          serverName: row.name,
          hostname: man.hostname,
          size: statSync(f).size,
          sha256: man.sha256,
          auto: opts.auto ?? false,
          // что стояло на сервере: по нему настройка поставит те же сервисы на чистый сервер
          manifest: { components: man.components, ...(setup ? { setup } : {}) },
        })
        .run();
      return backupId;
    } catch (e) {
      if (existsSync(f)) unlinkSync(f);
      throw e;
    } finally {
      this.uploads.delete(token);
    }
  }

  /**
   * Забрать удержанный агентом архив кусками backup.read в файл копии; итог - sha256 файла.
   * Ошибка - исключение (недописанный файл удалит create).
   */
  private async pull(serverId: string, id: string, file: string): Promise<string> {
    mkdirSync(dirname(file), { recursive: true });
    const hash = createHash('sha256');
    const fd = openSync(file, 'w', 0o600);
    try {
      let offset = 0;
      for (;;) {
        const r = await this.registry.request<{ data: string; eof: boolean }>(
          serverId,
          'backup.read',
          { id, offset, size: PULL_CHUNK },
          { timeoutMs: 60_000 },
        );
        const part = Buffer.from(r.data, 'base64');
        offset += part.length;
        if (offset > MAX_BACKUP_BYTES) throw new Error('архив больше 2\u00a0ГБ');
        hash.update(part);
        writeSync(fd, part);
        if (r.eof) break;
        if (part.length === 0) throw new Error('агент перестал отдавать архив');
      }
    } finally {
      closeSync(fd);
    }
    return hash.digest('hex');
  }

  /** Файл по ссылке агента; ссылка гаснет. Недействительна - null. */
  take(token: string): string | null {
    this.sweep();
    const d = this.links.get(token);
    if (!d || d.used || !existsSync(this.file(d.backupId))) return null;
    d.used = true;
    return this.file(d.backupId);
  }

  /** Удалить копию: строку и архив. Не было - false. */
  remove(bid: string): boolean {
    const res = this.db
      .delete(backups)
      .where(eq(backups.id, bid))
      .returning({ id: backups.id })
      .all();
    if (existsSync(this.file(bid))) unlinkSync(this.file(bid));
    return res.length > 0;
  }

  /** Копия с её manifest и именем сервера; нет копии или архива - null. */
  get(bid: string) {
    const row = this.db.select().from(backups).where(eq(backups.id, bid)).get();
    return row && existsSync(this.file(bid)) ? row : null;
  }

  /**
   * Агент скачивает архив и раскладывает компоненты (пусто - все). Сервисы на сервере уже
   * должны стоять: это делает настройка сервера или команды каталога. Ошибка - исключение.
   */
  async restore(
    serverId: string,
    bid: string,
    components: string[],
    onStream: (channel: string, chunk: string) => void,
  ): Promise<void> {
    const row = this.get(bid);
    if (!row) throw Object.assign(new Error('резервная копия не найдена'), { statusCode: 404 });
    if (!this.registry.isOnline(serverId))
      throw Object.assign(new Error('сервер не в сети'), { statusCode: 409 });
    this.sweep();
    const token = randomBytes(24).toString('base64url');
    this.links.set(token, { backupId: bid, expires: Date.now() + LINK_TTL_MS });
    try {
      await this.registry.request(
        serverId,
        'backup.restore',
        {
          downloadUrl: `${this.env.PANEL_PUBLIC_URL}/api/agent/backups/download/${token}`,
          sha256: row.sha256,
          components,
        },
        { timeoutMs: 20 * 60_000, onStream },
      );
    } finally {
      this.links.delete(token);
    }
  }
}
