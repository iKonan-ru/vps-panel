import type { BackupAuto } from '@vps/protocol';
import { and, desc, eq, gt } from 'drizzle-orm';
import type { AgentRegistry } from '../agents/registry.js';
import type { Db } from '../db/index.js';
import { backups, servers } from '../db/schema.js';
import type { actionJournal } from './action-journal.js';
import { busyAction, initiator } from './action-lock.js';
import type { BackupRestorer } from './backup-restore.js';
import { newId } from './ids.js';
import { schedule } from './schedule.js';
import { esc } from './telegram.js';

const HOUR = 60 * 60_000;
/** Новая копия - через сутки после прошлой; проверка раз в полчаса, поэтому запас. */
const DUE_MS = 24 * HOUR - 30 * 60_000;
/** После неудачи - следующая попытка не раньше. */
const RETRY_MS = 3 * HOUR;

interface Deps {
  db: Db;
  registry: AgentRegistry;
  journal: Pick<ReturnType<typeof actionJournal>, 'background'>;
  restorer: BackupRestorer;
  hub: { broadcast: (m: { type: 'server.changed'; serverId: string }) => void };
  /** Уведомление о сбое (событие serverBackupFail). */
  notify: (serverId: string, text: string) => Promise<unknown>;
}

/**
 * Автоматические копии серверов: раз в сутки у серверов с backup_keep > 0, по одной за раз;
 * сверх backup_keep удаляются самые старые автоматические (ручные не трогаются).
 */
export class AutoBackups {
  /** Последняя неудача по серверу: время и текст (в памяти, до удачной копии). */
  private failed = new Map<string, { at: number; error: string }>();
  private running = false;

  constructor(private d: Deps) {}

  start() {
    return schedule(() => void this.tick(), 10 * 60_000, 30 * 60_000);
  }

  status(serverId: string): BackupAuto {
    const row = this.d.db
      .select({ keep: servers.backupKeep })
      .from(servers)
      .where(eq(servers.id, serverId))
      .get();
    return {
      keep: row?.keep ?? 0,
      lastAt: this.lastAt(serverId),
      error: this.failed.get(serverId)?.error ?? null,
    };
  }

  /** keep 0 - выключить; уменьшение сразу убирает лишние автоматические копии. */
  setKeep(serverId: string, keep: number) {
    this.d.db.update(servers).set({ backupKeep: keep }).where(eq(servers.id, serverId)).run();
    if (keep > 0) this.prune(serverId, keep);
    else this.failed.delete(serverId);
  }

  forget(serverId: string) {
    this.failed.delete(serverId);
  }

  private lastAt(serverId: string): string | null {
    return (
      this.d.db
        .select({ at: backups.createdAt })
        .from(backups)
        .where(and(eq(backups.serverId, serverId), eq(backups.auto, true)))
        .orderBy(desc(backups.createdAt))
        .limit(1)
        .get()?.at ?? null
    );
  }

  /** Серверы, которым пора: включено, в сети, прошли сутки и пауза после неудачи. */
  due(now = Date.now()): string[] {
    return this.d.db
      .select({ id: servers.id })
      .from(servers)
      .where(gt(servers.backupKeep, 0))
      .all()
      .map((r) => r.id)
      .filter((id) => {
        if (!this.d.registry.isOnline(id)) return false;
        const f = this.failed.get(id);
        if (f && now - f.at < RETRY_MS) return false;
        const last = this.lastAt(id);
        return !last || now - Date.parse(last) >= DUE_MS;
      });
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      for (const id of this.due()) await this.run(id);
    } finally {
      this.running = false;
    }
  }

  /** Одна автоматическая копия с записью в журнале действий; сервер занят - в следующий раз. */
  async run(serverId: string) {
    if (busyAction(this.d.db, serverId)) return;
    let error = '';
    const ok = await new Promise<boolean>((resolve) => {
      try {
        initiator.run('schedule', () =>
          this.d.journal.background(
            serverId,
            'backup.create',
            { components: [], auto: true },
            async (action) => {
              try {
                await this.d.restorer.create(serverId, [], action.stream, newId(), {
                  auto: true,
                });
              } catch (e) {
                error = e instanceof Error ? e.message : String(e);
                throw e;
              }
            },
            { after: resolve },
          ),
        );
      } catch (e) {
        // сервер успел занять другое действие: не сбой, попробуем в следующий раз
        if ((e as { statusCode?: number }).statusCode !== 409)
          error = e instanceof Error ? e.message : String(e);
        resolve(false);
      }
    });
    if (ok) {
      this.failed.delete(serverId);
      const keep = this.status(serverId).keep;
      if (keep > 0) this.prune(serverId, keep);
    } else if (error) {
      this.failed.set(serverId, { at: Date.now(), error });
      const name =
        this.d.db.select({ name: servers.name }).from(servers).where(eq(servers.id, serverId)).get()
          ?.name ?? serverId;
      await this.d
        .notify(serverId, `${esc(name)}: автоматическая резервная копия не создана: ${esc(error)}`)
        .catch(() => {});
    }
    this.d.hub.broadcast({ type: 'server.changed', serverId });
  }

  /** Оставить keep последних автоматических копий сервера. */
  private prune(serverId: string, keep: number) {
    const extra = this.d.db
      .select({ id: backups.id })
      .from(backups)
      .where(and(eq(backups.serverId, serverId), eq(backups.auto, true)))
      .orderBy(desc(backups.createdAt))
      .all()
      .slice(keep);
    for (const b of extra) this.d.restorer.remove(b.id);
    if (extra.length) this.d.hub.broadcast({ type: 'server.changed', serverId });
  }
}
