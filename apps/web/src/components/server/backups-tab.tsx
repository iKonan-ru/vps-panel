import { ActionPanel } from '@/components/action-output';
import { CreateDialog, RestoreDialog } from '@/components/server/backups-dialogs';
import { backupsApi } from '@/components/server/backups-model';
import { ActionBar } from '@/components/ui/action-bar';
import { Alert } from '@/components/ui/alert';
import { Button, buttonClass } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { useConfirm } from '@/components/ui/confirm';
import { Input } from '@/components/ui/input';
import { Presence } from '@/components/ui/presence';
import { Section } from '@/components/ui/section';
import { Switch } from '@/components/ui/switch';
import { TBody, THead, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { ago, bytes, dateTime } from '@/lib/format';
import { serverLock } from '@/lib/servers';
import { useAction } from '@/lib/use-action';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BACKUP_AUTO_KEEP_DEFAULT,
  BACKUP_AUTO_KEEP_MAX,
  type BackupInfo,
  type ServerDetail,
} from '@vps/protocol';
import { Archive, ArchiveRestore, Download, Trash2, Upload } from 'lucide-react';
import { useId, useState } from 'react';

/** Вкладка "Бэкапы": создание, копии этого сервера и восстановление на любой сервер. */
export function BackupsTab({ s }: { s: ServerDetail }) {
  const ask = useConfirm();
  const qc = useQueryClient();
  const online = s.status === 'online';
  const lock = serverLock(s);
  const canAct = online && !lock.busy;
  const { data: all } = useQuery({
    queryKey: ['backups'],
    queryFn: backupsApi.list,
    refetchInterval: 60_000,
  });
  const mine = (all ?? []).filter((b) => b.serverId === s.id);
  // пароль резервных копий общий с копией панели: им шифруются скачанные файлы
  const { data: pb } = useQuery({
    queryKey: ['panel-backup'],
    queryFn: () => api<{ passwordSet: boolean }>('/api/panel-backup'),
  });
  const passwordSet = pb?.passwordSet ?? false;
  const op = useAction();
  const [action, setAction] = useState<{ id: string; title: string } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [restore, setRestore] = useState<BackupInfo | null>(null);

  async function remove(b: BackupInfo) {
    const ok = await ask({
      title: `Удалить резервную копию от ${dateTime(b.createdAt)}?`,
      okLabel: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    await op.run(async () => {
      await backupsApi.remove(b.id);
      await qc.invalidateQueries({ queryKey: ['backups'] });
    });
  }

  const components = (b: BackupInfo) => [
    ...(b.auto
      ? [
          <Chip key="auto" tone="accent" title="Создана автоматически">
            авто
          </Chip>,
        ]
      : []),
    ...(b.manifest.components ?? []).map((c) => (
      <Chip key={c.id} title={c.title}>
        {c.id}
      </Chip>
    )),
  ];
  /** Кнопки бэкапа: в строке таблицы и в карточке на мобиле. */
  const backupActions = (b: BackupInfo) => (
    <ActionBar
      dense
      actions={[
        // файл шифруется паролем резервных копий: без пароля скачать нечем
        passwordSet
          ? {
              key: 'download',
              label: 'Скачать',
              icon: <Download className="size-3.5" />,
              href: `/api/backups/${b.id}/download`,
              node: (
                <a
                  href={`/api/backups/${b.id}/download`}
                  download
                  className={buttonClass({ size: 'icon-sm', variant: 'ghost' })}
                  title="Скачать (зашифровано паролем резервных копий)"
                  aria-label="Скачать"
                >
                  <Download className="size-3.5" />
                </a>
              ),
            }
          : {
              key: 'download',
              label: 'Скачать',
              icon: <Download className="size-3.5" />,
              disabled: true,
              title:
                'Нет пароля резервных копий: его задают в \u00abНастройках\u00bb, вкладка \u00abПанель\u00bb',
            },
        {
          key: 'restore',
          label: 'Восстановить',
          icon: <ArchiveRestore className="size-3.5" />,
          onClick: () => setRestore(b),
          // восстановление и удаление - не поверх идущего бэкапа или другого действия
          disabled: !canAct,
          title: lock.reason,
          mobile: true,
        },
        {
          key: 'remove',
          label: 'Удалить копию',
          icon: <Trash2 className="size-3.5" />,
          variant: 'danger',
          group: 'danger',
          disabled: !canAct,
          title: lock.reason,
          onClick: () => void remove(b),
        },
      ]}
    />
  );

  return (
    <>
      {op.error && <Alert tone="bad">{op.error}</Alert>}
      {action && (
        <ActionPanel title={action.title} actionId={action.id} onHide={() => setAction(null)} />
      )}
      <Section
        title={
          <span className="inline-flex items-center gap-2">
            <Archive className="size-4 text-muted" />
            Резервные копии
          </span>
        }
        info="Конфиги и пользователи 3X-UI, WDTT, MTProxyL и Amnezia, сертификаты, настройки port-sync. Восстановление возможно на сервер, где эти сервисы уже установлены."
        extra={<Chip>{mine.length}</Chip>}
        actions={
          <Button
            size="sm"
            variant="primary"
            disabled={!canAct}
            title={lock.reason}
            onClick={() => setCreateOpen(true)}
            label="Создать копию"
          >
            <Upload className="size-3.5" />
          </Button>
        }
      >
        <AutoBackups serverId={s.id} busy={op.busy} run={op.run} />
        <div className="hidden md:block">
          <Table>
            <THead>
              <tr>
                <th>Дата</th>
                <th>Состав</th>
                <th>Размер</th>
                <th />
              </tr>
            </THead>
            <TBody>
              {mine.map((b) => (
                <tr key={b.id}>
                  <td className="whitespace-nowrap">
                    <div>{dateTime(b.createdAt)}</div>
                    <div className="text-xs text-muted">{ago(b.createdAt)}</div>
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1">{components(b)}</div>
                  </td>
                  <td className="whitespace-nowrap text-muted">{bytes(b.size)}</td>
                  <td>
                    <div className="flex justify-end gap-1">{backupActions(b)}</div>
                  </td>
                </tr>
              ))}
              {mine.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-muted">
                    Копий пока нет
                  </td>
                </tr>
              )}
            </TBody>
          </Table>
        </div>
        {/* на мобиле - карточки: кнопки таблицы уходят за край экрана */}
        <div className="divide-y divide-border md:hidden">
          {mine.map((b) => (
            <div key={b.id} className="flex flex-col gap-1.5 px-4 py-3">
              <div className="flex items-baseline gap-2">
                <span>{dateTime(b.createdAt)}</span>
                <span className="text-xs text-muted">{ago(b.createdAt)}</span>
                <div className="grow" />
                <span className="text-xs text-muted">{bytes(b.size)}</span>
              </div>
              <div className="flex flex-wrap gap-1">{components(b)}</div>
              <div className="mt-1 flex gap-1">{backupActions(b)}</div>
            </div>
          ))}
          {mine.length === 0 && (
            <div className="px-4 py-4 text-center text-muted">Копий пока нет</div>
          )}
        </div>
      </Section>

      <CreateDialog
        serverId={s.id}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onStarted={(id) => {
          setCreateOpen(false);
          setAction({ id, title: 'Создание резервной копии' });
        }}
      />
      {/* окно монтируется при открытии: каждое открытие - с чистой формой, без прошлой ошибки */}
      <Presence value={restore}>
        {(backup) => (
          <RestoreDialog
            backup={backup}
            defaultServerId={s.id}
            onClose={() => setRestore(null)}
            onStarted={(id, title) => {
              setRestore(null);
              setAction({ id, title });
            }}
          />
        )}
      </Presence>
    </>
  );
}

/** Автоматические копии: раз в сутки, хранить последние N; ручные копии не удаляются. */
function AutoBackups({
  serverId,
  busy,
  run,
}: {
  serverId: string;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<unknown>;
}) {
  const qc = useQueryClient();
  const key = ['backups-auto', serverId];
  const { data: st, isFetching } = useQuery({
    queryKey: key,
    queryFn: () => backupsApi.auto(serverId),
    refetchInterval: 60_000,
  });
  const [keep, setKeep] = useState('');
  const id = useId();
  if (!st) return null;
  const on = st.keep > 0;
  const value = keep === '' ? String(st.keep || BACKUP_AUTO_KEEP_DEFAULT) : keep;
  const n = Number(value);
  const valid = Number.isInteger(n) && n >= 1 && n <= BACKUP_AUTO_KEEP_MAX;
  const locked = busy || isFetching;

  const save = (next: number) =>
    run(async () => {
      await backupsApi.setAuto(serverId, next);
      setKeep('');
      // кнопки - только после свежего состояния
      await Promise.all([
        qc.invalidateQueries({ queryKey: key }),
        qc.invalidateQueries({ queryKey: ['backups'] }),
      ]);
    });

  return (
    <div className="flex flex-col gap-2 border-b border-border px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-3">
          <Switch
            checked={on}
            disabled={locked || (!on && !valid)}
            label="Автоматические копии"
            onChange={() => void save(on ? 0 : n)}
          />
          <span className="text-[13px]">Автоматические копии</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          <label htmlFor={id}>хранить</label>
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            min={1}
            max={BACKUP_AUTO_KEEP_MAX}
            value={value}
            disabled={locked}
            onChange={(e) => setKeep(e.target.value)}
            className="h-7 w-20 px-2 text-[13px]"
          />
          {on && keep !== '' && n !== st.keep && (
            <Button size="sm" disabled={locked || !valid} onClick={() => void save(n)}>
              Сохранить
            </Button>
          )}
        </div>
        <span className="text-xs text-muted">
          раз в сутки
          {on && st.lastAt && <>, последняя {ago(st.lastAt)}</>}
        </span>
      </div>
      {on && st.error && <Alert tone="bad">Последняя попытка не удалась: {st.error}</Alert>}
    </div>
  );
}
