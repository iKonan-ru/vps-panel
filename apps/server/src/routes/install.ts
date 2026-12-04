import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AgentRegistry } from '../agents/registry.js';
import type { Env } from '../config.js';
import type { Db } from '../db/index.js';
import { servers } from '../db/schema.js';
import { actionJournal } from '../lib/action-journal.js';
import { installCommand, issueRegistration } from '../lib/agent-dist.js';
import { asRoot, loadPanelKey, sshRun } from '../lib/ssh.js';
import type { UiHub } from '../lib/ui-hub.js';

const AuthSchema = z
  .discriminatedUnion('mode', [
    z.object({ mode: z.literal('password'), password: z.string().min(1).max(200) }),
    z.object({ mode: z.literal('key') }),
  ])
  .and(
    z.object({
      user: z
        .string()
        .regex(/^[a-z_][a-z0-9_.-]{0,31}$/i)
        .default('root'),
    }),
  );
const InstallBody = AuthSchema.and(
  z.object({
    fingerprint: z
      .string()
      .regex(/^SHA256:[A-Za-z0-9+/]+$/)
      .max(100)
      .optional(),
  }),
);

/**
 * Установка агента по SSH. Пароль используется один раз и нигде не сохраняется; ключ панели -
 * альтернатива для серверов, где он добавлен в authorized_keys. Не под root установщик
 * запускается через sudo; пользователь не хранится: дальше панель ходит через агента и ключом
 * в root, который ставит агент. Вывод установщика стримится как обычное действие.
 */
export async function installRoutes(
  app: FastifyInstance,
  opts: { db: Db; env: Env; registry: AgentRegistry; hub: UiHub },
) {
  const { db, env, registry, hub } = opts;
  const journal = actionJournal(db, hub, registry);

  app.get('/api/panel/ssh-key', async () => ({ publicKey: loadPanelKey(env.DATA_DIR).publicKey }));

  /** Первое подключение: только отпечаток ключа хоста, без запуска установщика. */
  app.post('/api/servers/:id/ssh-host-key', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const auth = AuthSchema.parse(req.body);
    const row = (await db.select().from(servers).where(eq(servers.id, id)).limit(1))[0];
    if (!row) return reply.code(404).send({ error: 'сервер не найден' });
    const target = {
      host: row.host,
      port: row.sshPort,
      user: auth.user,
      knownFingerprint: '',
      auth:
        auth.mode === 'password'
          ? auth
          : { mode: 'key' as const, privateKey: loadPanelKey(env.DATA_DIR).privateKey },
    };
    try {
      const res = await sshRun(target, 'true', () => undefined, 30_000);
      if (!res.fingerprint) return reply.code(502).send({ error: 'SSH не вернул ключ хоста' });
      return { fingerprint: res.fingerprint };
    } catch (e) {
      return reply.code(502).send({ error: (e as Error).message });
    }
  });

  app.post('/api/servers/:id/install', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const auth = InstallBody.parse(req.body);
    const row = (await db.select().from(servers).where(eq(servers.id, id)).limit(1))[0];
    if (!row) return reply.code(404).send({ error: 'сервер не найден' });
    const knownFingerprint = auth.fingerprint ?? row.hostKeyFingerprint;
    if (!knownFingerprint) {
      return reply
        .code(400)
        .send({ error: 'сначала проверьте отпечаток SSH-хоста', code: 'host_key_required' });
    }

    // Новый одноразовый токен регистрации на каждую установку.
    const registrationToken = (await issueRegistration(db, id)) ?? '';

    // без проверки занятости: переустановкой чинят и зависшего агента
    const actionId = journal.background(
      id,
      'agent.install',
      { mode: auth.mode, user: auth.user },
      async (action) => {
        const out = (chunk: string) => action.stream('log', chunk);
        out(
          `Подключаюсь к ${auth.user}@${row.host}:${row.sshPort} (${auth.mode === 'password' ? 'пароль' : 'ключ панели'})...\n`,
        );
        const target = {
          host: row.host,
          port: row.sshPort,
          user: auth.user,
          knownFingerprint,
          auth:
            auth.mode === 'password'
              ? auth
              : { mode: 'key' as const, privateKey: loadPanelKey(env.DATA_DIR).privateKey },
        };
        const run = asRoot(auth.user, auth, installCommand(env, registrationToken));
        const res = await sshRun(target, run.command, out, undefined, run.input);
        if (res.fingerprint && res.fingerprint !== knownFingerprint) {
          throw new Error(`SSH: ключ хоста не совпадает с подтверждённым ${knownFingerprint}`);
        }
        if (!row.hostKeyFingerprint && res.fingerprint) {
          await db
            .update(servers)
            .set({ hostKeyFingerprint: res.fingerprint })
            .where(eq(servers.id, id));
          out(`Отпечаток ключа хоста запомнен: ${res.fingerprint}\n`);
        }
        if (res.exitCode !== 0) {
          out(`\nУстановщик завершился с кодом ${res.exitCode}\n`);
          return res.exitCode;
        }
        out('Жду, пока агент подключится к панели...\n');
        const okOnline = await waitOnline(registry, id, 60_000);
        out(
          okOnline
            ? 'Агент на связи.\n'
            : 'Агент не подключился за минуту: возможно, адрес панели недоступен с этого сервера.\n',
        );
        return okOnline ? 0 : 2;
      },
      { force: true, after: () => hub.broadcast({ type: 'server.changed', serverId: id }) },
    );

    return { actionId };
  });

  /** Сброс отпечатка хоста: после переустановки ОС ключ сервера меняется. */
  app.delete('/api/servers/:id/host-key', async (req) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    await db.update(servers).set({ hostKeyFingerprint: '' }).where(eq(servers.id, id));
    return { ok: true };
  });
}

function waitOnline(
  registry: AgentRegistry,
  serverId: string,
  timeoutMs: number,
): Promise<boolean> {
  if (registry.isOnline(serverId)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onOnline = (id: string) => {
      if (id !== serverId) return;
      cleanup();
      resolve(true);
    };
    const t = setTimeout(() => {
      cleanup();
      resolve(false);
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(t);
      registry.off('online', onOnline);
    };
    registry.on('online', onOnline);
  });
}
