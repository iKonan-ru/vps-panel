import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentRegistry } from '../src/agents/registry.js';
import type { Env } from '../src/config.js';
import { type Db, createDb } from '../src/db/index.js';
import { actionLog, backups, servers } from '../src/db/schema.js';
import { actionJournal } from '../src/lib/action-journal.js';
import { AutoBackups } from '../src/lib/backup-auto.js';
import { BackupRestorer } from '../src/lib/backup-restore.js';

let dir: string;
let db: Db;
let fail: string | null;
let online: boolean;
const archive = Buffer.from('archive');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vps-bk-auto-'));
  db = createDb(dir);
  db.insert(servers).values({ id: 's1', name: 'Alpha', host: '203.0.113.5' }).run();
  fail = null;
  online = true;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const registry = {
  isOnline: () => online,
  refreshInventory: async () => {},
  supports: (_id: string, m: string) => m === 'backup.read',
  request: async (_id: string, method: string, p: Record<string, unknown>) => {
    if (method === 'backup.create') {
      if (fail) throw new Error(fail);
      return {
        sha256: createHash('sha256').update(archive).digest('hex'),
        archiveSize: archive.length,
        hostname: 'alpha',
        components: [{ id: 'xui' }],
      };
    }
    if (method === 'backup.read')
      return { data: archive.subarray(Number(p.offset)).toString('base64'), eof: true };
    if (method === 'awg.status') return { instances: [] };
    return { ok: true };
  },
} as unknown as AgentRegistry;

function make() {
  const env = { DATA_DIR: dir, PANEL_PUBLIC_URL: 'https://panel.example.com' } as Env;
  const hub = { broadcast: () => {} };
  const restorer = new BackupRestorer(db, env, registry);
  const sent: string[] = [];
  const auto = new AutoBackups({
    db,
    registry,
    journal: actionJournal(db, hub as never, registry),
    restorer,
    hub,
    notify: async (_id, text) => sent.push(text),
  });
  return { auto, restorer, sent };
}

/** Копия задним числом: hoursAgo часов назад, с файлом архива. */
function old(restorer: BackupRestorer, id: string, hoursAgo: number, auto = true) {
  mkdirSync(join(dir, 'backups'), { recursive: true });
  writeFileSync(restorer.file(id), 'x');
  db.insert(backups)
    .values({
      id,
      serverId: 's1',
      serverName: 'Alpha',
      createdAt: new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
      auto,
    })
    .run();
}

const autoIds = () =>
  db
    .select()
    .from(backups)
    .where(eq(backups.auto, true))
    .all()
    .map((b) => b.id);

describe('автоматические копии сервера', () => {
  it('выключены (0) - сервер не в очереди; включены и копий нет - пора', () => {
    const { auto } = make();
    expect(auto.due()).toEqual([]);
    auto.setKeep('s1', 7);
    expect(auto.due()).toEqual(['s1']);
    online = false;
    expect(auto.due()).toEqual([]);
  });

  it('автоматическая копия моложе суток - не пора; ручная на это не влияет', () => {
    const { auto, restorer } = make();
    auto.setKeep('s1', 7);
    old(restorer, 'manual', 1, false);
    expect(auto.due()).toEqual(['s1']);
    old(restorer, 'a1', 2);
    expect(auto.due()).toEqual([]);
    expect(auto.due(Date.now() + 23 * 3600_000)).toEqual(['s1']);
  });

  it('новая копия - автоматическая, лишние старые автоматические удаляются, ручные остаются', async () => {
    const { auto, restorer } = make();
    for (let i = 0; i < 3; i++) old(restorer, `a${i}`, 30 + i);
    old(restorer, 'manual', 100, false);
    auto.setKeep('s1', 2);
    // уменьшение сразу оставляет 2 последних
    expect(autoIds().sort()).toEqual(['a0', 'a1']);
    expect(existsSync(restorer.file('a2'))).toBe(false);
    await auto.tick();
    const ids = autoIds();
    expect(ids).toHaveLength(2);
    expect(ids).toContain('a0');
    expect(ids).not.toContain('a1');
    expect(existsSync(restorer.file('a1'))).toBe(false);
    expect(db.select().from(backups).where(eq(backups.id, 'manual')).get()).toBeTruthy();
    const log = db.select().from(actionLog).all();
    expect(log.map((r) => [r.kind, r.initiator, r.exitCode])).toEqual([
      ['backup.create', 'schedule', 0],
    ]);
    expect(auto.status('s1')).toMatchObject({ keep: 2, error: null });
    expect(auto.due()).toEqual([]);
  });

  it('сбой: уведомление, ошибка в статусе и пауза перед следующей попыткой', async () => {
    const { auto, sent } = make();
    auto.setKeep('s1', 7);
    fail = 'диск полон';
    await auto.tick();
    expect(sent).toEqual(['Alpha: автоматическая резервная копия не создана: диск полон']);
    expect(auto.status('s1').error).toBe('диск полон');
    expect(auto.due()).toEqual([]);
    expect(auto.due(Date.now() + 3 * 3600_000 + 1000)).toEqual(['s1']);
    fail = null;
    await auto.run('s1');
    expect(auto.status('s1').error).toBeNull();
    expect(autoIds()).toHaveLength(1);
  });

  it('сервер занят другим действием - без копии и без уведомления', async () => {
    const { auto, sent } = make();
    auto.setKeep('s1', 7);
    db.insert(actionLog).values({ id: 'x', serverId: 's1', kind: 'backup.restore' }).run();
    await auto.tick();
    expect(autoIds()).toHaveLength(0);
    expect(sent).toEqual([]);
    expect(auto.status('s1').error).toBeNull();
  });
});
