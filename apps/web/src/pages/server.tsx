import { Breadcrumbs } from '@/components/breadcrumbs';
import { ClientsChip, ConnsCount } from '@/components/server-conns';
import { ServerOrigin } from '@/components/server-origin';
import { PausedChip, ServerStatusChip } from '@/components/server-status';
import { ServerActions } from '@/components/server/active-actions';
import { AwgTab } from '@/components/server/awg/awg-tab';
import { BackupsTab } from '@/components/server/backups-tab';
import { CertsTab } from '@/components/server/certs/certs-tab';
import { ConnsTab } from '@/components/server/conns-tab';
import { DockerTab } from '@/components/server/docker-tab';
import { FirewallTab } from '@/components/server/firewall-tab';
import { FullCleanupDialog } from '@/components/server/full-cleanup-dialog';
import { IpChangeDialog } from '@/components/server/ip-change-dialog';
import { LogTab } from '@/components/server/log-tab';
import { MigrateDialog } from '@/components/server/migrate-dialog';
import { MtproxylTab } from '@/components/server/mtproxyl/mtproxyl-tab';
import { OpenfluxTab } from '@/components/server/openflux-tab';
import { OverviewTab } from '@/components/server/overview-tab';
import { RebootDialog } from '@/components/server/reboot-dialog';
import {
  EditServerDialog,
  ReinstallDialog,
  RemoveDialog,
} from '@/components/server/server-dialogs';
import { SshKeysTab } from '@/components/server/ssh-keys-tab';
import { WdttTab } from '@/components/server/wdtt-tab';
import { XuiTab } from '@/components/server/xui-tab';
import { ServerTags } from '@/components/servers/server-tags';
import { ActionBar } from '@/components/ui/action-bar';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { useConfirm } from '@/components/ui/confirm';
import { CopyText } from '@/components/ui/copy-text';
import { PageTitle } from '@/components/ui/page-title';
import { LoadState } from '@/components/ui/placeholder';
import { Presence } from '@/components/ui/presence';
import { Tabs } from '@/components/ui/tabs';
import { actions } from '@/lib/actions';
import { api } from '@/lib/api';
import { loadChunk } from '@/lib/chunk';
import { cn } from '@/lib/cn';
import { agentVersionShort, cap, uptime } from '@/lib/format';
import { showAction, useActionRunning } from '@/lib/server-actions';
import { serverLock, useServer } from '@/lib/servers';
import { useAction } from '@/lib/use-action';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { type ServerDetail, cpuModelLabel } from '@vps/protocol';
import {
  ArrowLeftRight,
  ChevronDown,
  Pause,
  Pencil,
  Play,
  Power,
  RefreshCw,
  Trash2,
  Truck,
  Wand2,
  Wrench,
} from 'lucide-react';
import { Suspense, lazy, useState } from 'react';

// терминал (xterm, около 300 КБ) - отдельным куском, по открытию вкладки
const TerminalTab = lazy(() =>
  loadChunk(() => import('@/components/server/terminal-tab')).then((m) => ({
    default: m.TerminalTab,
  })),
);

type Tab =
  | 'overview'
  | 'conns'
  | 'firewall'
  | 'docker'
  | 'certs'
  | 'backups'
  | 'xui'
  | 'mtproxyl'
  | 'awg'
  | 'wdtt'
  | 'openflux'
  | 'terminal'
  | 'keys'
  | 'log';
/** Вкладка с service показывается, только если агент нашёл сервис. */
const tabs: { id: Tab; title: string; service?: string }[] = [
  { id: 'overview', title: 'Обзор' },
  { id: 'conns', title: 'Подключения' },
  { id: 'xui', title: '3X-UI', service: 'xui' },
  { id: 'mtproxyl', title: 'MTProxyL', service: 'mtproxyl' },
  { id: 'awg', title: 'AWG', service: 'amnezia' },
  { id: 'wdtt', title: 'WDTT', service: 'wdtt' },
  { id: 'openflux', title: 'OpenFlux', service: 'openflux' },
  { id: 'docker', title: 'Docker' },
  { id: 'terminal', title: 'Терминал' },
  { id: 'keys', title: 'Ключи' },
  { id: 'firewall', title: 'Firewall' },
  { id: 'certs', title: 'Сертификаты' },
  { id: 'backups', title: 'Резервные копии' },
  { id: 'log', title: 'Журнал' },
];

const NO_AGENT_TABS = new Set<Tab>(['overview', 'backups', 'log']);

/** Карточка сервера: шапка с действиями и вкладки. */
export function ServerPage() {
  const params = useParams({ strict: false }) as { id: string; tab?: string };
  const id = params.id;
  const navigate = useNavigate();
  const [fullCleanup, setFullCleanup] = useState<ServerDetail | null>(null);
  // на узком экране в шапке всегда только адрес, остальное раскрывается
  const [infoOpen, setInfoOpen] = useState(false);
  const { data: serverData, isLoading, error } = useServer(id);
  const s = serverData ?? fullCleanup;
  // вкладка - в адресе; неизвестная или без сервиса на сервере - обзор. OpenFlux открывается и
  // без него ("Новый канал" из обзора ставит его), но в ряду вкладок его тогда нет
  // без агента (ещё не подключался) - только обзор, копии (загрузить файл копии) и журнал:
  // остальные вкладки берут данные у агента и были бы пустыми
  const available = s
    ? tabs.filter(
        (t) =>
          (s.status !== 'no-agent' || NO_AGENT_TABS.has(t.id)) &&
          (!t.service ||
            s.services.some((x) => x.kind === t.service) ||
            (t.id === 'openflux' && params.tab === 'openflux')),
      )
    : tabs;
  const tab: Tab = available.some((t) => t.id === params.tab) ? (params.tab as Tab) : 'overview';
  const setTab = (t: Tab) =>
    void navigate({ to: '/servers/$id/$tab', params: { id, tab: t }, replace: false });
  const [reboot, setReboot] = useState(false);
  const [ipChange, setIpChange] = useState(false);
  const [migrate, setMigrate] = useState(false);
  const [rename, setRename] = useState(false);
  const [reinstall, setReinstall] = useState(false);
  const [remove, setRemove] = useState(false);
  const agentStart = useAction();
  const pause = useAction();
  const ask = useConfirm();
  const qc = useQueryClient();
  // обновление агента, запущенное с этой страницы: его ход - в списке под вкладками
  const [agentAction, setAgentAction] = useState<string | null>(null);
  const agentRunning = useActionRunning(id, agentAction);

  async function updateAgent() {
    if (!s) return;
    await agentStart.run(async () => {
      const r = await actions.agentUpdate(s.id);
      setAgentAction(r.actionId);
      showAction(s.id, {
        id: r.actionId,
        title: 'Обновление агента',
        holds: true,
        cancel: () => actions.agentUpdateCancel(s.id),
      });
    });
  }

  async function setPaused(paused: boolean) {
    if (!s) return;
    await pause.run(async () => {
      if (
        paused &&
        !(await ask({
          title: `Приостановить \u00ab${s.name}\u00bb?`,
          text: 'Сервер пропадёт из подписок и с личных страниц, ключи и сервисы на нём останутся. Уже добавленные в приложения конфиги AWG и прокси Telegram не удалятся.',
          okLabel: 'Приостановить',
        }))
      )
        return;
      await api(`/api/servers/${s.id}/pause`, { method: 'POST', json: { paused } });
      await qc.invalidateQueries({ queryKey: ['servers'] });
    });
  }

  if (isLoading && !fullCleanup) return <Card className="p-8 text-muted">Загрузка&hellip;</Card>;
  if ((error && !fullCleanup) || !s)
    return <Card className="p-8 text-bad">{cap(error?.message ?? 'сервер не найден')}</Card>;
  const inv = s.inventory;
  // сведения шапки, кроме адреса: на узком экране свёрнуты; ! - иначе inline-flex контейнера перебивает hidden
  const more = infoOpen ? '' : 'max-md:hidden!';
  const online = s.status === 'online';
  const noAgent = s.status === 'no-agent';
  const lock = serverLock(s);
  // агент обновляется: запуск, своё обновление до конца вывода или обновление по данным панели
  const agentUpdating = agentStart.busy || agentRunning || s.agentUpdating;

  return (
    <>
      <Breadcrumbs items={[{ label: 'Серверы', to: '/' }, { label: s.name }]} />

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <PageTitle hero>{s.name}</PageTitle>
            {/* плашки и карандаш переносятся вместе: один карандаш на своей строке терялся */}
            <div className="flex items-center gap-3">
              <ServerStatusChip s={s} />
              <PausedChip s={s} />
              <ClientsChip s={s} />
              {s.panelHost && (
                <Chip tone="accent" title="Сервер панели">
                  панель
                </Chip>
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label="Настройки сервера"
                title="Настройки сервера"
                onClick={() => setRename(true)}
              >
                <Pencil className="size-3.5" />
              </Button>
            </div>
          </div>
          <ServerTags tags={s.tags} onPick={(tag) => void navigate({ to: '/', search: { tag } })} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] leading-7 text-muted [&>*]:inline-flex [&>*]:h-7 [&>*]:items-center">
            <CopyText text={s.host} />
            <ServerOrigin hosting={s.hosting} className="text-[13px]" />
            <span className={more}>SSH {s.sshPort}</span>
            {inv && (
              <>
                <span className={more}>{inv.host.os}</span>
                <span className={more}>ядро {inv.host.kernel}</span>
                {cpuModelLabel(inv.host.cpuModel) && (
                  <span title={inv.host.cpuModel} className={more}>
                    {cpuModelLabel(inv.host.cpuModel)}
                  </span>
                )}
                <span title={inv.host.agentVersion} className={cn('gap-1.5', more)}>
                  агент {agentVersionShort(s.agentVersion ?? inv.host.agentVersion)}
                  {agentUpdating ? (
                    <Chip tone="update" dot pulse className="text-[11px]">
                      обновляется
                    </Chip>
                  ) : (
                    s.agentUpdateAvailable && (
                      <Chip tone="warn" className="text-[11px]">
                        есть обновление
                      </Chip>
                    )
                  )}
                </span>
              </>
            )}
            {s.metrics && <span className={more}>аптайм {uptime(s.metrics.uptimeSec)}</span>}
            {online && (
              <span className={more}>
                <ConnsCount m={s.metrics} />
              </span>
            )}
            <button
              type="button"
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((v) => !v)}
              className="gap-1 text-xs text-accent md:hidden!"
            >
              {infoOpen ? 'Скрыть' : 'Подробнее'}
              <ChevronDown
                className={cn('size-3.5 transition-transform', infoOpen && 'rotate-180')}
              />
            </button>
          </div>
        </div>
        <div className="grow" />
        <ActionBar
          topbar
          actions={[
            {
              key: 'agent',
              // без агента всё это неприменимо, а "Установить агент" - в обзоре
              hidden: noAgent,
              label: 'Обновить агент',
              icon: <RefreshCw className={cn('size-3.5', agentUpdating && 'animate-spin')} />,
              onClick: () => void updateAgent(),
              disabled: !online || lock.busy || agentUpdating,
              title: lock.reason,
              // на узком экране кнопкой - только когда есть что обновлять
              mobile: Boolean(s.agentUpdateAvailable || agentUpdating),
            },
            {
              key: 'setup',
              hidden: noAgent,
              label: 'Настроить сервер',
              icon: <Wand2 className="size-3.5" />,
              onClick: () =>
                void navigate({
                  to: '/servers/$id/setup',
                  params: { id },
                  search: { backup: undefined, migrate: undefined, wipe: undefined },
                }),
              disabled: !online || lock.busy || agentUpdating,
              title: lock.reason ?? 'Ключ панели, безопасность, сервисы и клиенты одним действием',
            },
            {
              key: 'migrate',
              hidden: noAgent,
              label: 'Перенести на другой сервер',
              icon: <Truck className="size-3.5" />,
              onClick: () => setMigrate(true),
              // старый сервер может быть уже недоступен: перенос - из его копии
              disabled: lock.busy || agentUpdating,
              title: lock.reason ?? 'Сервисы, данные и клиенты\u00a0\u2014 на другой сервер панели',
            },
            {
              key: 'reinstall',
              hidden: noAgent,
              label: 'Переустановить агент',
              icon: <Wrench className="size-3.5" />,
              onClick: () => setReinstall(true),
              // переустановка - и для зависшего агента, но не поверх своего обновления
              disabled: agentUpdating,
            },
            {
              key: 'ip',
              label: 'Сменить IP-адрес',
              icon: <ArrowLeftRight className="size-3.5" />,
              title: lock.reason ?? 'Перевести сервер на новый адрес от хостера',
              onClick: () => setIpChange(true),
              disabled: lock.busy || agentUpdating,
            },
            {
              key: 'pause',
              label: s.pausedAt ? 'Возобновить' : 'Приостановить',
              icon: s.pausedAt ? <Play className="size-3.5" /> : <Pause className="size-3.5" />,
              title:
                lock.reason ??
                (s.pausedAt
                  ? 'Снова выдавать сервер клиентам'
                  : 'Временно не выдавать сервер клиентам'),
              onClick: () => void setPaused(!s.pausedAt),
              disabled: lock.busy || agentUpdating || pause.busy,
              mobile: s.pausedAt !== null,
              short: 'Возобновить',
            },
            {
              key: 'reboot',
              hidden: noAgent,
              label: 'Перезагрузить сервер',
              icon: <Power className="size-3.5" />,
              onClick: () => setReboot(true),
              disabled: !online || lock.busy || agentUpdating,
              title: lock.reason,
            },
            {
              key: 'full-cleanup',
              label: 'Очистить сервер от панели',
              icon: <Trash2 className="size-3.5" />,
              onClick: () => setFullCleanup(s),
              disabled: (!online && !s.panelHost) || lock.busy || agentUpdating,
              title: lock.reason,
              variant: 'danger',
              group: 'danger',
              menu: true,
            },
            {
              key: 'remove',
              label: 'Удалить из панели',
              icon: <Trash2 className="size-3.5" />,
              onClick: () => setRemove(true),
              disabled: lock.busy || agentUpdating,
              title: lock.reason,
              variant: 'danger',
              group: 'danger',
              menu: true,
            },
          ]}
        />
      </div>

      <Tabs items={available} value={tab} onChange={setTab} />

      {agentStart.error && <Alert tone="bad">Не удалось обновить агент: {agentStart.error}</Alert>}
      {!online && s.status !== 'no-agent' && tab !== 'log' && (
        <Alert>
          {agentUpdating
            ? 'Агент обновляется, связь восстановится через несколько секунд'
            : 'Сервер не в сети: показаны последние данные, действия недоступны'}
        </Alert>
      )}
      {pause.error && <Alert tone="bad">{pause.error}</Alert>}
      <ServerActions s={s} />
      {noAgent && tab !== 'log' && (
        <Alert className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span>Агент ещё не подключался</span>
          <Button size="sm" variant="primary" onClick={() => setReinstall(true)}>
            <Wrench className="size-3.5" />
            Установить агент
          </Button>
        </Alert>
      )}

      {/* fade-in - только прозрачность: transform сломал бы fixed у терминала на весь экран */}
      <div key={tab} className="flex animate-fade-in flex-col gap-5 [&>*]:shrink-0">
        {tab === 'overview' && <OverviewTab s={s} onTab={(t) => setTab(t as Tab)} />}
        {tab === 'conns' && <ConnsTab s={s} />}
        {tab === 'firewall' && <FirewallTab s={s} />}
        {tab === 'docker' && <DockerTab s={s} />}
        {tab === 'certs' && <CertsTab s={s} />}
        {tab === 'backups' && <BackupsTab s={s} />}
        {tab === 'xui' && <XuiTab s={s} />}
        {tab === 'mtproxyl' && <MtproxylTab s={s} />}
        {tab === 'awg' && <AwgTab s={s} />}
        {tab === 'wdtt' && <WdttTab s={s} />}
        {tab === 'openflux' && <OpenfluxTab s={s} />}
        {tab === 'terminal' && (
          <Suspense fallback={<LoadState />}>
            <TerminalTab s={s} />
          </Suspense>
        )}
        {tab === 'keys' && <SshKeysTab s={s} />}
        {tab === 'log' && <LogTab serverId={s.id} />}
      </div>

      <RebootDialog serverId={s.id} name={s.name} open={reboot} onClose={() => setReboot(false)} />
      <MigrateDialog serverId={id} open={migrate} onClose={() => setMigrate(false)} />
      <IpChangeDialog
        serverId={s.id}
        host={s.host}
        paused={s.pausedAt !== null}
        onResume={() => setPaused(false)}
        open={ipChange}
        onClose={() => setIpChange(false)}
      />
      <Presence value={rename && s}>
        {(x) => (
          <EditServerDialog
            serverId={x.id}
            name={x.name}
            tags={x.tags}
            onClose={() => setRename(false)}
          />
        )}
      </Presence>
      <ReinstallDialog
        serverId={s.id}
        host={s.host}
        first={noAgent}
        open={reinstall}
        onClose={() => setReinstall(false)}
      />
      <RemoveDialog serverId={s.id} name={s.name} open={remove} onClose={() => setRemove(false)} />
      <Presence value={fullCleanup}>
        {(server) => <FullCleanupDialog s={server} onClose={() => setFullCleanup(null)} />}
      </Presence>
    </>
  );
}
