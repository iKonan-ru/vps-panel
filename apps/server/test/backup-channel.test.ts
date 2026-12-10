import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentRegistry } from '../src/agents/registry.js';
import type { Env } from '../src/config.js';
import { type Db, createDb } from '../src/db/index.js';
import { backups, servers } from '../src/db/schema.js';
import { BackupRestorer } from '../src/lib/backup-restore.js';

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vps-bk-chan-'));
  db = createDb(dir);
  db.insert(servers).values({ id: 's1', name: 'Alpha', host: '203.0.113.5' }).run();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Агент, который держит архив у себя и отдаёт его кусками backup.read. */
function agent(archive: Buffer, opts: { sha?: string; channel?: boolean } = {}) {
  const calls: { method: string; p: Record<string, unknown> }[] = [];
  const registry = {
    isOnline: () => true,
    supports: (_id: string, m: string) => opts.channel !== false && m === 'backup.read',
    request: async (_id: string, method: string, p: Record<string, unknown>) => {
      calls.push({ method, p });
      if (method === 'backup.create')
        return {
          sha256: opts.sha ?? createHash('sha256').update(archive).digest('hex'),
          archiveSize: archive.length,
          hostname: 'alpha',
          components: [{ id: 'xui' }],
        };
      if (method === 'backup.read') {
        const off = Number(p.offset);
        const part = archive.subarray(off, off + Number(p.size));
        return { data: part.toString('base64'), eof: off + part.length >= archive.length };
      }
      if (method === 'awg.status') return { instances: [] };
      return { ok: true };
    },
  } as unknown as AgentRegistry;
  const env = { DATA_DIR: dir, PANEL_PUBLIC_URL: 'https://panel.example.com' } as Env;
  return { restorer: new BackupRestorer(db, env, registry), calls };
}

describe('копия сервера по каналу агента', () => {
  it('архив больше одного куска собирается целиком, агент получает hold и drop', async () => {
    const archive = Buffer.alloc(1_300_000, 7);
    const { restorer, calls } = agent(archive);
    const id = await restorer.create('s1', [], () => {});
    expect(readFileSync(restorer.file(id)).equals(archive)).toBe(true);
    const create = calls.find((c) => c.method === 'backup.create');
    expect(create?.p.hold).toEqual(expect.any(String));
    expect(create?.p.uploadUrl).toBeUndefined();
    expect(calls.filter((c) => c.method === 'backup.read').length).toBe(3);
    expect(calls.at(-1)).toEqual({ method: 'backup.drop', p: { id: create?.p.hold } });
    expect(db.select().from(backups).get()?.size).toBe(archive.length);
  });

  it('контрольная сумма не совпала: копии нет, файл удалён, архив у агента удалён', async () => {
    const { restorer, calls } = agent(Buffer.from('data'), { sha: 'bad' });
    await expect(restorer.create('s1', [], () => {}, 'b1')).rejects.toThrow('повреждённым');
    expect(existsSync(restorer.file('b1'))).toBe(false);
    expect(db.select().from(backups).all()).toHaveLength(0);
    expect(calls.at(-1)?.method).toBe('backup.drop');
  });

  it('агент без backup.read получает адрес загрузки, как раньше', async () => {
    const { restorer, calls } = agent(Buffer.from('data'), { channel: false });
    await expect(restorer.create('s1', [], () => {})).rejects.toThrow('не дошёл');
    const create = calls.find((c) => c.method === 'backup.create');
    expect(create?.p.uploadUrl).toMatch(
      /^https:\/\/panel\.example\.com\/api\/agent\/backups\/upload\//,
    );
    expect(create?.p.hold).toBeUndefined();
    expect(calls.some((c) => c.method === 'backup.read')).toBe(false);
  });
});
