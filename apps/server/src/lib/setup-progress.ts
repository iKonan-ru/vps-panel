import { type GService, type SetupProgress, serviceByCommand } from '@vps/protocol';
import type { Db } from '../db/index.js';
import { getJsonSetting } from './settings.js';

/** Ход последней настройки сервера в setting. */
export const progressKey = (serverId: string) => `setup.progress.${serverId}`;

/** Сервисы, которые последняя настройка сервера ещё не поставила: ждут, ставятся или упали. */
export function pendingServices(db: Db, serverId: string): Set<GService> {
  const p = getJsonSetting<SetupProgress | null>(db, progressKey(serverId), null);
  return new Set(
    (p?.steps ?? [])
      .filter((s) => s.state !== 'done' && s.state !== 'skipped')
      .flatMap((s) => serviceByCommand(s.id)?.binding ?? []),
  );
}
