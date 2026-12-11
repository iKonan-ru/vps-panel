import { isIP } from 'node:net';
import {
  type ConnsView,
  HostingSchema,
  type ServerDetail,
  type ServerSummary,
  TAG_MAX,
  actionTitle,
} from '@vps/protocol';
import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AgentRegistry } from '../agents/registry.js';
import { toSummary } from '../agents/state.js';
import { busyAction } from '../lib/action-lock.js';

import type { Env } from '../config.js';
import type { Db } from '../db/index.js';
import { actionLog, servers } from '../db/schema.js';
import { installCommand, issueRegistration, latestAgentVersion } from '../lib/agent-dist.js';
import { nextPeriod, rollPaymentDate } from '../lib/billing.js';
import type { ConnsHub } from '../lib/conns-hub.js';
import { newId } from '../lib/ids.js';
import { panelAddresses } from '../lib/panel-host.js';
import type { PanelProxy } from '../lib/panel-proxy.js';
import { removeServer } from '../lib/server-remove.js';
import { ensureTags } from '../lib/tags.js';
import type { UiHub } from '../lib/ui-hub.js';

const Host = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .refine(
    (v) =>
      isIP(v) !== 0 ||
      /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(v),
    'host: IP-адрес или доменное имя',
  );

const CreateSchema = z.object({
  name: z.string().min(1).max(64),
  host: Host,
  sshPort: z.number().int().min(1).max(65535).optional(),
  tags: z
    .array(z.string().max(TAG_MAX * 2))
    .max(50)
    .optional(),
  hosting: HostingSchema.partial().optional(),
});

const PatchSchema = CreateSchema.partial();

type HostingPatch = {
  [K in keyof z.infer<typeof HostingSchema>]?: z.infer<typeof HostingSchema>[K] | undefined;
};

function hostingToRow(h: HostingPatch | undefined) {
  if (!h) return {};
  const out: Partial<typeof servers.$inferInsert> = {};
  if (h.provider !== undefined) out.provider = h.provider;
  if (h.providerServerName !== undefined) out.providerServerName = h.providerServerName;
  if (h.providerUrl !== undefined) out.providerUrl = h.providerUrl;
  if (h.country !== undefined) out.country = h.country;
  if (h.price !== undefined) out.price = h.price;
  if (h.currency !== undefined) out.currency = h.currency;
  if (h.billingMonths !== undefined) out.billingMonths = h.billingMonths;
  if (h.nextPaymentAt !== undefined) {
    // сегодняшняя или прошедшая дата сразу становится следующей, не дожидаясь часовой проверки
    const rolled =
      h.nextPaymentAt && h.billingMonths ? rollPaymentDate(h.nextPaymentAt, h.billingMonths) : null;
    out.nextPaymentAt = rolled ?? h.nextPaymentAt;
  }
  if (h.notes !== undefined) out.notes = h.notes;
  return out;
}

export async function serverRoutes(
  app: FastifyInstance,
  opts: {
    db: Db;
    registry: AgentRegistry;
    env: Env;
    hub: UiHub;
    conns: ConnsHub;
    proxy?: PanelProxy;
  },
) {
  const { db, registry, env, hub, conns, proxy } = opts;
  const withLinks = (s: ServerSummary): ServerSummary =>
    proxy ? { ...s, panelLinks: proxy.links(s.id, s.name, s.services) } : s;

  const panelIps = () => panelAddresses(env.PANEL_PUBLIC_URL);

  app.get('/api/servers', async (): Promise<ServerSummary[]> => {
    const rows = await db.select().from(servers).orderBy(servers.name);
    const latest = latestAgentVersion(env.AGENT_DIR);
    const ips = await panelIps();
    return rows.map((r) => withLinks(toSummary(r, registry, latest, ips)));
  });

  app.post('/api/servers', async (req, reply) => {
    const body = CreateSchema.parse(req.body);
    const id = newId();
    await db.insert(servers).values({
      id,
      name: body.name,
      host: body.host,
      sshPort: body.sshPort ?? 22,
      tags: ensureTags(db, body.tags ?? []),
      ...hostingToRow(body.hosting),
    });
    const registrationToken = (await issueRegistration(db, id)) ?? '';
    return reply
      .code(201)
      .send({ id, registrationToken, installCommand: installCommand(env, registrationToken) });
  });

  app.get('/api/servers/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const row = (await db.select().from(servers).where(eq(servers.id, id)).limit(1))[0];
    if (!row) return reply.code(404).send({ error: 'сервер не найден' });
    const cache = row.statusCache ?? {};
    // незавершённые действия: после перезагрузки страницы их вывод показывается снова
    const activeActions = (
      await db
        .select({
          id: actionLog.id,
          kind: actionLog.kind,
          params: actionLog.params,
          startedAt: actionLog.startedAt,
        })
        .from(actionLog)
        .where(and(eq(actionLog.serverId, id), isNull(actionLog.finishedAt)))
        .orderBy(actionLog.startedAt)
    ).map(({ params, ...a }) => ({ ...a, title: actionTitle(a.kind, params) }));
    // после действия агент присылает свежее состояние: до него кнопки действий неактивны
    if (registry.isRefreshing(id))
      activeActions.push({
        id: `refresh:${id}`,
        kind: 'status.refresh',
        title: actionTitle('status.refresh'),
        startedAt: new Date().toISOString(),
      });
    const inventory = cache.inventory ?? null;
    const detail: ServerDetail = {
      ...withLinks(toSummary(row, registry, latestAgentVersion(env.AGENT_DIR), await panelIps())),
      inventory,
      metricsAt: registry.latestMetrics(row.id)?.at ?? cache.metricsAt ?? null,
      activeActions,
    };
    return detail;
  });

  /** Подключения сервера по адресам: снимок агента с подписями панели (клиент, вход каскада, сервер). */
  app.get('/api/servers/:id/connections', async (req, reply): Promise<ConnsView | undefined> => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const row = (await db.select().from(servers).where(eq(servers.id, id)).limit(1))[0];
    if (!row) return reply.code(404).send({ error: 'сервер не найден' });
    return (await conns.view(id)) ?? undefined;
  });

  app.patch('/api/servers/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const body = PatchSchema.parse(req.body);
    if ((body.host !== undefined || body.sshPort !== undefined) && busyAction(db, id))
      return reply
        .code(409)
        .send({ error: 'дождитесь завершения действия перед изменением подключения' });
    const patch: Partial<typeof servers.$inferInsert> = { ...hostingToRow(body.hosting) };
    if (body.name !== undefined) patch.name = body.name;
    if (body.host !== undefined) patch.host = body.host;
    if (body.sshPort !== undefined) {
      const current = db.select().from(servers).where(eq(servers.id, id)).get();
      if (current?.agentTokenHash && body.sshPort !== current.sshPort)
        return reply.code(409).send({
          error: 'используйте смену SSH-порта с проверкой подключения в настройках сервера',
        });
      patch.sshPort = body.sshPort;
    }
    if (body.tags !== undefined) patch.tags = ensureTags(db, body.tags);
    if (!Object.keys(patch).length)
      return reply.code(400).send({ error: 'не указаны поля для обновления' });
    const res = await db
      .update(servers)
      .set(patch)
      .where(eq(servers.id, id))
      .returning({ id: servers.id });
    if (res.length === 0) return reply.code(404).send({ error: 'сервер не найден' });
    hub.broadcast({ type: 'server.changed', serverId: id });
    return { ok: true };
  });

  // "Оплачено": дата следующего платежа - на период вперёд от указанной (не от сегодня): платёж
  // за этот период внесён, напоминание и жёлтая дата уходят до следующего
  app.post('/api/servers/:id/paid', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const row = db.select().from(servers).where(eq(servers.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'сервер не найден' });
    if (!row.nextPaymentAt) return reply.code(400).send({ error: 'дата оплаты не указана' });
    const next = nextPeriod(row.nextPaymentAt, row.billingMonths);
    if (!next) return reply.code(400).send({ error: 'дата оплаты не распознана' });
    db.update(servers).set({ nextPaymentAt: next }).where(eq(servers.id, id)).run();
    hub.broadcast({ type: 'server.changed', serverId: id });
    return { nextPaymentAt: next };
  });

  app.delete('/api/servers/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    if (!removeServer({ db, env, registry, hub }, id))
      return reply.code(404).send({ error: 'сервер не найден' });
    return { ok: true };
  });

  /** Новый одноразовый токен и команда установки (переустановка агента). */
  app.post('/api/servers/:id/registration', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    const registrationToken = await issueRegistration(db, id);
    if (!registrationToken) return reply.code(404).send({ error: 'сервер не найден' });
    return { registrationToken, installCommand: installCommand(env, registrationToken) };
  });
}
