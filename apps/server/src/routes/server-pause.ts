import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/index.js';
import { servers } from '../db/schema.js';
import type { actionJournal } from '../lib/action-journal.js';
import type { Cascades } from '../lib/cascades.js';
import type { GClients } from '../lib/gclients.js';
import type { RuReach } from '../lib/ru-reach.js';
import type { UiHub } from '../lib/ui-hub.js';

/**
 * Пауза сервера: панель перестаёт выдавать его подключения клиентам (подписки, личные страницы,
 * каскады через него). На сервере ничего не меняется, привязки и ключи остаются, поэтому пауза
 * ставится и недоступному серверу, а после возобновления ссылки те же.
 */
export async function serverPauseRoutes(
  app: FastifyInstance,
  opts: {
    db: Db;
    hub: Pick<UiHub, 'broadcast'>;
    gc: Pick<GClients, 'kick'>;
    reach: Pick<RuReach, 'check'>;
    journal: Pick<ReturnType<typeof actionJournal>, 'quick'>;
    cascades: Pick<Cascades, 'afterExitChange'>;
  },
) {
  const { db, hub, gc, reach, journal, cascades } = opts;

  app.post('/api/servers/:id/pause', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const { paused } = z.object({ paused: z.boolean() }).parse(req.body);
    const row = db
      .select({ pausedAt: servers.pausedAt })
      .from(servers)
      .where(eq(servers.id, id))
      .get();
    if (!row) return reply.code(404).send({ error: 'сервер не найден' });
    if (Boolean(row.pausedAt) === paused) return { ok: true };
    await journal.quick(
      id,
      paused ? 'server:pause' : 'server:resume',
      {},
      async () => {
        db.update(servers)
          .set({ pausedAt: paused ? new Date().toISOString() : null })
          .where(eq(servers.id, id))
          .run();
        hub.broadcast({ type: 'server.changed', serverId: id });
      },
      () => (paused ? 'Клиентам сервер не выдаётся' : 'Сервер снова выдаётся клиентам'),
    );
    cascades.afterExitChange(id);
    if (!paused) {
      gc.kick();
      void reach.check(id).catch(() => undefined);
    }
    return { ok: true };
  });
}
