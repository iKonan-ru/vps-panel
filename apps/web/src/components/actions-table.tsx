import { ActionCard, ActionStatusChip } from '@/components/action-output';
import { ServerOrigin } from '@/components/server-origin';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Dialog } from '@/components/ui/dialog';
import { Pager, usePaged } from '@/components/ui/pager';
import { Section } from '@/components/ui/section';
import { TBody, THead, Table } from '@/components/ui/table';
import { type ActionRow, actionName } from '@/lib/actions';
import { dateTime } from '@/lib/format';
import { Link } from '@tanstack/react-router';
import { FileText } from 'lucide-react';
import { useState } from 'react';

/** Журнал действий с окном вывода; serverNames - колонка "Сервер" общего журнала. */
export function ActionsTable({
  title,
  rows,
  serverNames,
}: { title: string; rows: ActionRow[]; serverNames?: Map<string, string> }) {
  const [open, setOpen] = useState<ActionRow | null>(null);
  const paged = usePaged(rows);
  return (
    <>
      <Section title={title} extra={<Chip>{rows.length}</Chip>}>
        <Table>
          <THead>
            <tr>
              <th>Когда</th>
              {serverNames && <th>Сервер</th>}
              <th>Действие</th>
              <th>Результат</th>
              <th />
            </tr>
          </THead>
          <TBody>
            {paged.items.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap font-mono text-xs text-muted">
                  {dateTime(r.startedAt)}
                </td>
                {serverNames && (
                  <td>
                    {r.serverId === null ? (
                      <span className="text-muted">панель</span>
                    ) : serverNames.has(r.serverId) ? (
                      <>
                        <Link
                          to="/servers/$id"
                          params={{ id: r.serverId }}
                          className="hover:text-accent"
                        >
                          {serverNames.get(r.serverId)}
                        </Link>
                        <ServerOrigin id={r.serverId} className="block" />
                      </>
                    ) : (
                      <span className="text-muted">удалён</span>
                    )}
                  </td>
                )}
                <td>
                  {actionName(r)}
                  {r.initiator === 'telegram' && (
                    <Chip className="ml-2" title="Запущено из Telegram-бота">
                      Telegram
                    </Chip>
                  )}
                </td>
                <td>
                  <ActionStatusChip finishedAt={r.finishedAt} exitCode={r.exitCode} />
                </td>
                <td className="text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setOpen(r)}
                    label="Вывод"
                    short="Вывод"
                  >
                    <FileText className="size-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={serverNames ? 5 : 4} className="text-[13px] text-muted">
                  Действий пока не было
                </td>
              </tr>
            )}
          </TBody>
        </Table>
        <Pager {...paged} />
      </Section>
      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open ? actionName(open) : ''}
        wide
      >
        {open && <ActionCard bare title={null} actionId={open.id} />}
      </Dialog>
    </>
  );
}
