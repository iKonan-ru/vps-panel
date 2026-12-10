import { ActionCard } from '@/components/action-output';
import { actionTitles } from '@/lib/actions';
import { finishAction, hideAction, showAction, useShownActions } from '@/lib/server-actions';
import type { ServerDetail } from '@vps/protocol';
import { useEffect, useRef } from 'react';

/** Действия, которые запускает панель, а не вкладка: их вывод - здесь, когда бы они ни начались. */
const SHOWN_ALWAYS = (kind: string) =>
  kind === 'gclients.sync' || kind === 'mtproxyl:host' || kind.startsWith('command:');

/**
 * Ход действий сервера - одним списком под вкладками: запущенные с вкладок и из окон страницы
 * (showAction), начатые до открытия страницы и панелью.
 */
export function ServerActions({ s }: { s: ServerDetail }) {
  const openedAt = useRef(Date.now());
  const list = useShownActions(s.id);

  const active = s.activeActions;
  useEffect(() => {
    for (const a of active) {
      if (a.kind === 'status.refresh') continue;
      if (SHOWN_ALWAYS(a.kind) || new Date(a.startedAt).getTime() < openedAt.current - 1000)
        showAction(s.id, {
          id: a.id,
          title: actionTitles[a.kind] ?? a.kind.replace('command:', 'Команда '),
        });
    }
  }, [active, s.id]);

  return (
    <>
      {list.map((a) => (
        <ActionCard
          key={a.id}
          actionId={a.id}
          title={a.title}
          cancel={a.cancel}
          onFinished={(code) => finishAction(s.id, a.id, code)}
          onHide={a.holds && a.code === undefined ? undefined : () => hideAction(s.id, a.id)}
        />
      ))}
    </>
  );
}
