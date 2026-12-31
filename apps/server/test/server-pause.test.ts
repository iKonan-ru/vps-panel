import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/db/index.js';
import { gclientBindings, gclients, servers } from '../src/db/schema.js';
import { personalRoutes } from '../src/routes/personal.js';
import { serverPauseRoutes } from '../src/routes/server-pause.js';

const token = 'a'.repeat(32);

async function setup() {
  const db = createDb(':memory:');
  db.insert(servers)
    .values({ id: 's', name: 'Breezy Owl', host: '203.0.113.1' } as never)
    .run();
  db.insert(gclients).values({ id: 'c', name: 'Иван', slug: 'ivan-1', token }).run();
  db.insert(gclientBindings)
    .values([
      {
        id: 'mt',
        clientId: 'c',
        serverId: 's',
        service: 'mtproxyl',
        ref: 'ivan-1',
        links: ['tg://proxy?server=203.0.113.1&port=443&secret=ee00'],
        state: 'ok',
      },
      {
        id: 'awg',
        clientId: 'c',
        serverId: 's',
        service: 'awg',
        ref: '3|amnezia-awg2|key',
        links: [],
        state: 'ok',
      },
    ])
    .run();
  const quick = vi.fn(async (_s: string, _k: string, _p: unknown, fn: () => Promise<unknown>) =>
    fn(),
  );
  const check = vi.fn(async () => ({}));
  const kick = vi.fn();
  const afterExitChange = vi.fn();
  const app = Fastify();
  await app.register(serverPauseRoutes, {
    db,
    hub: { broadcast: () => {} } as never,
    gc: { kick },
    reach: { check } as never,
    journal: { quick } as never,
    cascades: { afterExitChange },
  });
  await app.register(personalRoutes, {
    db,
    registry: { isOnline: () => true } as never,
    box: {} as never,
    env: { PANEL_PUBLIC_URL: 'https://panel.example.com' } as never,
    apps: { list: () => ({ apps: [] }) } as never,
  });
  const pause = (paused: boolean, id = 's') =>
    app.inject({ method: 'POST', url: `/api/servers/${id}/pause`, payload: { paused } });
  const page = async (path = '') => app.inject({ method: 'GET', url: `/c/${token}${path}` });
  return { app, db, quick, check, kick, afterExitChange, pause, page };
}

describe('пауза сервера', () => {
  it('с личной страницы сервер пропадает и возвращается с теми же ссылками', async () => {
    const t = await setup();
    // номера блоков QR сквозные на все показы страницы
    const body = async () => (await t.page()).body.replace(/\bqr\d+/g, 'qr');
    const before = await body();
    const bindings = t.db.select().from(gclientBindings).all();
    expect(before).toContain('Breezy Owl');

    expect((await t.pause(true)).statusCode).toBe(200);
    expect(t.db.select().from(servers).get()?.pausedAt).toBeTruthy();
    expect((await t.page()).body).not.toContain('Breezy Owl');
    // прямая ссылка на конфиг AWG тоже не отдаёт его
    expect((await t.page('/awg/awg')).body).toContain('Сервер сейчас недоступен');
    expect((await t.page('/awg/awg/conf')).statusCode).toBe(404);
    expect(t.db.select().from(gclientBindings).all()).toEqual(bindings);
    expect(t.check).not.toHaveBeenCalled();

    expect((await t.pause(false)).statusCode).toBe(200);
    expect(t.db.select().from(servers).where(eq(servers.id, 's')).get()?.pausedAt).toBeNull();
    expect(await body()).toBe(before);
    expect(t.kick).toHaveBeenCalledTimes(1);
    expect(t.check).toHaveBeenCalledWith('s');
    expect(t.afterExitChange).toHaveBeenCalledTimes(2);
    expect(t.quick.mock.calls.map((c) => c[1])).toEqual(['server:pause', 'server:resume']);
  });

  it('повтор ничего не делает, нет сервера - 404', async () => {
    const t = await setup();
    expect((await t.pause(false)).statusCode).toBe(200);
    expect(t.quick).not.toHaveBeenCalled();
    expect((await t.pause(true, 'nope')).statusCode).toBe(404);
  });
});
