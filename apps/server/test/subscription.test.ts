import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Db, createDb } from '../src/db/index.js';
import { cascades, gclientBindings, gclientDevices, gclients, servers } from '../src/db/schema.js';
import { countryFlag } from '../src/lib/awg-config.js';
import {
  buildOpenfluxSubscription,
  buildSubscription,
  buildWdttSubscription,
  openfluxSubKey,
  rewriteLink,
  wdttProfile,
} from '../src/lib/subscription.js';
import { wdttLinks } from '../src/lib/wdtt.js';

describe('rewriteLink', () => {
  const raw =
    'vless://u@localhost:24443?flow=xtls-rprx-vision&security=reality&type=tcp#reality-ivan-5eae';
  it('адрес сервера вместо localhost, подпись "(флаг) Страна :: Хостинг" через %20', () => {
    expect(
      rewriteLink(raw, {
        host: '1.2.3.4',
        title: 'Финляндия :: Hoster',
        email: 'ivan-5eae',
        withInbound: false,
      }),
    ).toBe(
      `vless://u@1.2.3.4:24443?flow=xtls-rprx-vision&security=reality&type=tcp#${encodeURIComponent('Финляндия :: Hoster')}`,
    );
    expect(
      rewriteLink(raw, { host: '1.2.3.4', title: 'T', email: 'ivan-5eae', withInbound: false }),
    ).not.toContain('+');
  });
  it('несколько inbound-ов - имя inbound-а без email; внешний адрес не трогается', () => {
    const l = rewriteLink(raw, {
      host: 'h',
      title: 'Hoster',
      email: 'ivan-5eae',
      withInbound: true,
    });
    expect(decodeURIComponent(l.split('#')[1] ?? '')).toBe('Hoster :: reality');
    const ext = rewriteLink('vless://u@cdn.example:443?x=1#a-ivan-5eae', {
      host: 'h',
      title: 'T',
      email: 'ivan-5eae',
      withInbound: false,
    });
    expect(ext.startsWith('vless://u@cdn.example:443')).toBe(true);
  });
  it('флаг страны', () => {
    expect(countryFlag('FI')).toBe(String.fromCodePoint(0x1f1eb, 0x1f1ee));
    expect(countryFlag('Москва')).toBe('');
  });
});

let dir: string;
let db: Db;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sub-'));
  db = createDb(dir);
  db.insert(servers)
    .values({
      id: 's1',
      name: 'B Hoster',
      host: '1.1.1.1',
      provider: 'Hoster',
      country: 'FI',
    } as never)
    .run();
  db.insert(servers)
    .values({
      id: 's2',
      name: 'A Kappa',
      host: '2.2.2.2',
      provider: 'Kappa',
      country: 'DE',
    } as never)
    .run();
  db.insert(gclients).values({ id: 'c', name: 'Иван', slug: 'ivan-1', token: 'tok' }).run();
  for (const [id, s, links] of [
    ['b1', 's1', ['vless://u@localhost:1?x#r1-ivan-1', 'vless://u@localhost:2?x#r2-ivan-1']],
    ['b2', 's2', ['vless://u@127.0.0.1:3?x#r3-ivan-1']],
  ] as const)
    db.insert(gclientBindings)
      .values({
        id,
        clientId: 'c',
        serverId: s,
        service: 'xui',
        ref: 'ivan-1',
        links: [...links],
        state: 'ok',
      })
      .run();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('buildSubscription', () => {
  it('ссылки всех серверов, по имени сервера; выключенный - пусто; чужой токен - null', () => {
    const s = buildSubscription(db, 'tok');
    expect(s?.links).toHaveLength(3);
    expect(s?.links[0]).toContain('@2.2.2.2:3');
    expect(decodeURIComponent(s?.links[0]?.split('#')[1] ?? '')).toContain('Германия :: A Kappa');
    expect(decodeURIComponent(s?.links[1]?.split('#')[1] ?? '')).toContain(
      `${countryFlag('FI')} Финляндия :: B Hoster :: r1`,
    );
    expect(buildSubscription(db, 'nope')).toBeNull();
    // сервер выключили из глобальных клиентов - его ссылок нет, даже пока привязки на месте
    db.update(servers).set({ gclients: false }).where(eq(servers.id, 's2')).run();
    expect(buildSubscription(db, 'tok')?.links).toHaveLength(2);
    db.update(gclients).set({ enabled: false }).run();
    expect(buildSubscription(db, 'tok')?.links).toEqual([]);
  });
});

describe('пауза сервера', () => {
  const pause = (id: string, on: boolean) =>
    db
      .update(servers)
      .set({ pausedAt: on ? '2026-01-01T00:00:00.000Z' : null })
      .where(eq(servers.id, id))
      .run();

  it('ссылок сервера и каскадов через него нет, привязки целы; после возобновления - те же', () => {
    // порт 1 входа s1 ведёт через s2
    db.insert(cascades)
      .values({
        id: 'k',
        entryServerId: 's1',
        entryInboundId: 1,
        entryPort: 1,
        exitServerId: 's2',
        exitInboundId: 7,
      } as never)
      .run();
    const before = buildSubscription(db, 'tok')?.links;
    const bindings = db.select().from(gclientBindings).all();
    expect(before).toHaveLength(3);
    pause('s2', true);
    const links = buildSubscription(db, 'tok')?.links ?? [];
    expect(links).toHaveLength(1);
    expect(links[0]).toContain('@1.1.1.1:2');
    expect(db.select().from(gclientBindings).all()).toEqual(bindings);
    pause('s2', false);
    expect(buildSubscription(db, 'tok')?.links).toEqual(before);
  });

  it('нет и в подписках OpenFlux и WDTT; подписка OpenFlux не отзывается', () => {
    db.insert(gclientDevices).values({ id: 'd', clientId: 'c', name: '', type: 'android' }).run();
    const add = (service: string, link: string, deviceId: string | null = null) =>
      db
        .insert(gclientBindings)
        .values({
          id: service,
          clientId: 'c',
          serverId: 's1',
          service,
          deviceId,
          ref: 'r',
          links: [link],
          state: 'ok',
        })
        .run();
    add('openflux', 'openflux://x', 'd');
    add('wdtt', 'qwdtt://config?name=x&peer=1.1.1.1:1&pass=p');
    const counts = () => [
      buildOpenfluxSubscription(db, 'tok', 'd')?.profiles.length,
      buildWdttSubscription(db, 'tok')?.profiles.length,
    ];
    expect(counts()).toEqual([1, 1]);
    pause('s1', true);
    expect(counts()).toEqual([0, 0]);
    expect(buildOpenfluxSubscription(db, 'tok', 'd')?.status).toBe('active');
    pause('s1', false);
    expect(counts()).toEqual([1, 1]);
  });
});

describe('buildWdttSubscription', () => {
  it('профиль на сервер из ссылки qwdtt://; выключенный - пусто; чужой токен - null', () => {
    const l = wdttLinks({
      host: '1.1.1.1',
      dtlsPort: 56000,
      wgPort: 56001,
      password: 'pa ss',
      hashes: ['h1', 'h2'],
      name: 'Финляндия :: Hoster',
    });
    db.insert(gclientBindings)
      .values({
        id: 'w1',
        clientId: 'c',
        serverId: 's1',
        service: 'wdtt',
        ref: 'ivan-1',
        links: [l.qwdtt, l.wdtt],
        state: 'ok',
      })
      .run();
    expect(buildWdttSubscription(db, 'tok')?.profiles).toEqual([
      {
        name: 'Финляндия :: Hoster',
        peer: '1.1.1.1:56000',
        hashes: 'h1,h2',
        workers: 9,
        port: 9000,
        password: 'pa ss',
      },
    ]);
    expect(wdttProfile(`${l.qwdtt}&dk=key`).diagKey).toBe('key');
    expect(buildWdttSubscription(db, 'nope')).toBeNull();
    db.update(gclients).set({ enabled: false }).run();
    expect(buildWdttSubscription(db, 'tok')?.profiles).toEqual([]);
  });
});

describe('подписка OpenFlux', () => {
  const token = 'b'.repeat(32);
  beforeEach(() => {
    db.insert(gclients).values({ id: 'o', name: 'Анна', slug: 'anna-1', token }).run();
    db.insert(gclientDevices)
      .values([
        { id: 'd1', clientId: 'o', name: 'Pixel', type: 'android' },
        { id: 'd2', clientId: 'o', name: 'Mac', type: 'macos' },
        { id: 'dx', clientId: 'c', name: 'чужое', type: 'android' },
      ])
      .run();
    db.insert(gclientBindings)
      .values(
        (
          [
            ['o1', 'd1', 's1', ['openflux://v1/a'], 'ok'],
            ['o2', 'd1', 's2', ['openflux://v1/b'], 'error'],
            ['o3', 'd2', 's1', ['openflux://v1/mac'], 'ok'],
          ] as const
        ).map(([id, deviceId, serverId, links, state]) => ({
          id,
          clientId: 'o',
          deviceId,
          serverId,
          service: 'openflux',
          ref: `vp-${id}`,
          links: [...links],
          state,
        })),
      )
      .run();
  });

  it('только каналы своего устройства; сбой синхронизации сервер не убирает', () => {
    const s = buildOpenfluxSubscription(db, token, 'd1');
    expect(s?.status).toBe('active');
    expect(s?.profiles.map((p) => [p.id, p.link])).toEqual([
      ['s2', 'openflux://v1/b'],
      ['s1', 'openflux://v1/a'],
    ]);
    expect(s?.profiles[1]?.name).toContain('Финляндия :: B Hoster');
    // ссылки ещё нет (канал заводится) - сервера в подписке нет
    db.update(gclientBindings).set({ links: [] }).where(eq(gclientBindings.id, 'o1')).run();
    expect(buildOpenfluxSubscription(db, token, 'd1')?.profiles.map((p) => p.id)).toEqual(['s2']);
    db.update(servers).set({ gclients: false }).where(eq(servers.id, 's2')).run();
    expect(buildOpenfluxSubscription(db, token, 'd1')?.profiles).toEqual([]);
  });

  it('выключенный клиент, удалённое и чужое устройство - отзыв без ссылок; чужой токен - null', () => {
    const revoked = { name: 'Анна', status: 'revoked', profiles: [] };
    expect(buildOpenfluxSubscription(db, token, 'dx')).toEqual(revoked);
    expect(buildOpenfluxSubscription(db, 'nope', 'd1')).toBeNull();
    db.update(gclientDevices).set({ deletedAt: 'x' }).where(eq(gclientDevices.id, 'd1')).run();
    expect(buildOpenfluxSubscription(db, token, 'd1')).toEqual(revoked);
    db.update(gclients).set({ enabled: false }).where(eq(gclients.id, 'o')).run();
    expect(buildOpenfluxSubscription(db, token, 'd2')).toEqual(revoked);
  });

  it('ключ ведёт на документ version 1; у iPhone ключа нет', async () => {
    const Fastify = (await import('fastify')).default;
    const { subscriptionRoutes } = await import('../src/routes/subscription.js');
    const app = Fastify();
    await app.register(subscriptionRoutes, { db });
    const key = openfluxSubKey('https://sub.example.com', token, { id: 'd1', type: 'android' });
    const url = new URL(new URLSearchParams(key?.split('?')[1]).get('u') ?? '');
    expect(url.origin).toBe('https://sub.example.com');
    const r = await app.inject({ method: 'GET', url: url.pathname });
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toMatchObject({ version: 1, title: 'Анна', status: 'active', expires: 0 });
    // правила приложения: id профиля, непустое имя
    for (const p of r.json().profiles) {
      expect(p.id).toMatch(/^[A-Za-z0-9_.-]{1,64}$/);
      expect(p.name).not.toBe('');
    }
    const bad = await app.inject({ method: 'GET', url: `/sub/${'c'.repeat(32)}/openflux/d1` });
    expect(bad.statusCode).toBe(404);
    expect(openfluxSubKey('https://sub.example.com', token, { id: 'i', type: 'ios' })).toBeNull();
    await app.close();
  });
});

describe('GET /sub/<токен>', () => {
  it('название подписки - имя клиента (base64, до 25 символов)', async () => {
    const Fastify = (await import('fastify')).default;
    const { subscriptionRoutes } = await import('../src/routes/subscription.js');
    const app = Fastify();
    await app.register(subscriptionRoutes, { db });
    const token = 'a'.repeat(32);
    db.insert(gclients)
      .values({ id: 'gt', name: 'Виктория Константинопольская', slug: 'vk', token } as never)
      .run();
    const r = await app.inject({ method: 'GET', url: `/sub/${token}` });
    expect(r.statusCode).toBe(200);
    const h = String(r.headers['profile-title'] ?? '');
    expect(Buffer.from(h.replace(/^base64:/, ''), 'base64').toString()).toBe(
      'Виктория Константинопольс',
    );
    await app.close();
  });
});
