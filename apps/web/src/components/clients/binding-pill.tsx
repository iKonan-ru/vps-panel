import { deviceTitle } from '@/components/clients/binding-states';
import { dotClass, liveText } from '@/components/clients/live-stats';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { ago } from '@/lib/format';
import type { GBinding, GDevice, GLiveBinding } from '@vps/protocol';
import { QrCode as QrCodeIcon } from 'lucide-react';

const serviceOrder: Record<GBinding['service'], number> = {
  xui: 0,
  mtproxyl: 1,
  wdtt: 2,
  awg: 3,
  openflux: 4,
  naive: 5,
};

/** Привязки по серверам (по имени сервера), внутри - в порядке serviceOrder. */
export function byServer(bindings: GBinding[]): [string, GBinding[]][] {
  const m = new Map<string, GBinding[]>();
  for (const b of bindings) m.set(b.serverId, [...(m.get(b.serverId) ?? []), b]);
  return [...m.entries()]
    .map(([id, list]) => {
      const sorted = [...list].sort((x, y) => serviceOrder[x.service] - serviceOrder[y.service]);
      return [id, sorted] as [string, GBinding[]];
    })
    .sort((x, y) => (x[1][0]?.serverName ?? '').localeCompare(y[1][0]?.serverName ?? ''));
}

export function pillLabel(b: GBinding, device: GDevice | undefined) {
  if (b.service === 'xui') return b.xuiInbounds ? 'VLESS (свой набор)' : 'VLESS';
  if (b.service === 'mtproxyl') return 'MTProxy';
  if (b.service === 'wdtt') return 'WDTT';
  if (b.service === 'naive') return 'Браузер';
  if (b.service === 'openflux')
    return `OpenFlux${device ? `\u00a0\u2014 ${deviceTitle(device)}` : ''}`;
  return `AWG ${b.awg?.major ?? '3'}.x${device ? `\u00a0\u2014 ${deviceTitle(device)}` : ''}`;
}

/** Плашка услуги на сервере; кнопка открывает подписку, ссылки или конфиг с QR. */
export function BindingPill({
  b,
  device,
  live,
  onOpen,
}: {
  b: GBinding;
  device: GDevice | undefined;
  live?: GLiveBinding | undefined;
  onOpen: (() => void) | undefined;
}) {
  const label = pillLabel(b, device);
  // VLESS без ссылок: своих inbound-ов VLESS на сервере нет, в подписке этого сервера нет
  const noVless = b.state === 'ok' && b.service === 'xui' && b.linkCount === 0;
  // b.error при state ok - пояснение синхронизации (VLESS выключены в 3X-UI)
  const state = noVless
    ? `${b.error || 'на сервере нет inbound VLESS'}, в подписке его нет`
    : b.state === 'ok'
      ? 'работает'
      : b.state === 'pending'
        ? 'ждёт синхронизации'
        : 'ошибка';
  const detail =
    b.state === 'ok' && b.service === 'xui' && !noVless
      ? `${b.ref}, ссылок ${b.linkCount}, синхронизировано ${ago(b.updatedAt)}`
      : '';
  const custom = b.xuiInbounds
    ? `свой набор inbound (${b.xuiInbounds.length}), правится на вкладке 3X-UI сервера`
    : '';
  const title = [`${label}: ${state}`, liveText(live), detail, custom].filter(Boolean).join('; ');
  const opens = b.service === 'awg' ? 'конфиг' : b.service === 'xui' ? 'подписка' : 'ссылки';
  const dot = (
    <span
      className={cn(
        'size-2 shrink-0 rounded-full',
        noVless ? 'border border-muted' : dotClass(b.state, live),
      )}
    />
  );
  if (onOpen)
    return (
      <Button size="sm" className="max-w-full" onClick={onOpen} title={`${title}; ${opens} и QR`}>
        {dot}
        <span className="min-w-0 truncate">{label}</span>
        <QrCodeIcon className="size-3.5 shrink-0 text-muted" />
      </Button>
    );
  return (
    <span
      title={title}
      className="inline-flex h-7.5 max-w-full items-center gap-1.5 rounded-lg border border-border px-2.5 text-[13px]"
    >
      {dot}
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
}
