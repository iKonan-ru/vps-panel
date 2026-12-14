import { AccessEditor, accessRemoves } from '@/components/clients/access-editor';
import { pillLabel } from '@/components/clients/binding-pill';
import { BrowserExtList } from '@/components/clients/browser-ext';
import { DeviceSelect } from '@/components/device-select';
import { MtLinksView } from '@/components/links/mt-links';
import { WdttLinksView } from '@/components/links/wdtt-links';
import { useServerLabel } from '@/components/server-origin';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useConfirm } from '@/components/ui/confirm';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { LinkButton } from '@/components/ui/link-button';
import { QrCode } from '@/components/ui/qr-code';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';
import { useQuery } from '@tanstack/react-query';
import {
  type GBinding,
  type GBindingLinks,
  type GBrowserExt,
  type GClientAccess,
  type GDevice,
  type GServer,
  SERVICES,
  accessAllows,
} from '@vps/protocol';
import { type FormEvent, useState } from 'react';

/** Ссылки MTProxy, WDTT, OpenFlux или прокси для браузера (у него - ещё расширения из exts). */
export function ProxyLinks({
  clientId,
  binding,
  exts = [],
}: { clientId: string; binding: GBinding; exts?: GBrowserExt[] }) {
  const { data, error } = useQuery({
    queryKey: ['gclient-links', binding.id],
    queryFn: () => api<GBindingLinks>(`/api/gclients/${clientId}/links/${binding.id}`),
    gcTime: 0,
  });
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  if (!data) return <div className="text-sm text-muted">Загрузка&hellip;</div>;
  if (data.wdtt) return <WdttLinksView links={data.wdtt} />;
  if (binding.service === 'naive') {
    const link = data.links[0] ?? '';
    return (
      <div className="flex flex-col gap-4">
        <BrowserExtList exts={exts} serverId={binding.serverId} />
        <div className="text-[13px] text-muted">
          Расширение для браузера&nbsp;&mdash; на личной странице клиента. Ссылка для NaiveProxy
          (NekoBox и&nbsp;др.) содержит пароль.
        </div>
        <LinkButton href={link} size="md" wide copyTitle="Скопировать ссылку">
          naive+https
        </LinkButton>
      </div>
    );
  }
  if (binding.service === 'openflux') {
    const link = data.links[0] ?? '';
    return (
      <div className="flex flex-col gap-3">
        <div className="text-[13px] text-muted">
          Ссылка содержит ключ канала; канал рассчитан на одно устройство
        </div>
        <QrCode text={link} alt="QR-код ссылки OpenFlux" level="L" />
        <LinkButton href={link} variant="primary" size="md" wide copyTitle="Скопировать ссылку">
          Открыть в OpenFlux
        </LinkButton>
      </div>
    );
  }
  return <MtLinksView links={data.links} label={binding.ref} />;
}

export function RenameForm({
  name: initial,
  note: initialNote,
  onSave,
}: { name: string; note: string; onSave: (name: string, note: string) => Promise<void> }) {
  const [name, setName] = useState(initial);
  const [note, setNote] = useState(initialNote);
  const save = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void save.run(() => onSave(name.trim(), note));
      }}
    >
      <Field label="Имя" htmlFor="gc-rename">
        <Input
          id="gc-rename"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={64}
          autoFocus
        />
      </Field>
      <Field label="Заметка" htmlFor="gc-renote">
        <Input
          id="gc-renote"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
        />
      </Field>
      {save.error && <Alert tone="bad">{save.error}</Alert>}
      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          disabled={save.busy || !name.trim() || (name.trim() === initial && note === initialNote)}
        >
          Сохранить
        </Button>
      </div>
    </form>
  );
}

/** Сервисы, которые заводятся на устройство: только их выбирают в доступе устройства. */
const DEVICE_SERVICES = SERVICES.filter((x) => x.per === 'device').map((x) => x.binding);

export function DeviceForm({
  device,
  clientAccess,
  bindings,
  onSave,
}: {
  device: GDevice | null;
  clientAccess: GClientAccess;
  /** заведённое у этого устройства */
  bindings: GBinding[];
  onSave: (d: {
    name: string;
    type: string;
    awg20: boolean;
    access: GClientAccess;
  }) => Promise<void>;
}) {
  const [d, setD] = useState({
    name: device?.name ?? '',
    type: device?.type ?? '',
    awg20: device?.awg20 ?? false,
    access: device?.access ?? null,
  });
  const { data: allServers } = useQuery({
    queryKey: ['gclient-servers'],
    queryFn: () => api<GServer[]>('/api/gclients/servers'),
  });
  // только серверы, где сервис на устройство стоит (или уже заведён) и разрешён клиенту
  const servers = (allServers ?? []).filter((s) =>
    DEVICE_SERVICES.some(
      (x) =>
        accessAllows(clientAccess, s.id, x) &&
        (s[x] || bindings.some((b) => b.serverId === s.id && b.service === x)),
    ),
  );
  const routersOnly =
    d.type !== 'router'
      ? servers.filter((s) => s.active && s.awgRoutersOnly).map((s) => s.name)
      : [];
  const ask = useConfirm();
  const label = useServerLabel();
  const removes = accessRemoves(bindings, d.access);
  const removed = [...new Set(removes.map((b) => b.serverId))].map(
    (sid) =>
      `${label(sid, removes.find((b) => b.serverId === sid)?.serverName ?? '')}: ${removes
        .filter((b) => b.serverId === sid)
        .map((b) => pillLabel(b, undefined))
        .join(', ')}`,
  );
  // двойной тап по "Добавить" не заведёт два устройства
  const save = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void save.run(async () => {
          if (
            removes.length > 0 &&
            !(await ask({
              title: 'Убрать с серверов?',
              text: 'Снятые сервисы устройства будут удалены с серверов. При возврате конфиг AWG будет новым.',
              okLabel: 'Убрать',
              danger: true,
            }))
          )
            return;
          await onSave({ ...d, name: d.name.trim() });
        });
      }}
    >
      <Field label="Устройство" htmlFor="gd-type" hint="по нему выбираются MTU и приложения">
        <DeviceSelect id="gd-type" value={d.type} onChange={(type) => setD({ ...d, type })} />
      </Field>
      <Field label="Название" htmlFor="gd-name">
        <Input
          id="gd-name"
          value={d.name}
          onChange={(e) => setD({ ...d, name: e.target.value })}
          maxLength={64}
          placeholder="iPhone 15"
        />
      </Field>
      <Checkbox
        checked={d.awg20}
        onChange={(e) => setD({ ...d, awg20: e.target.checked })}
        label="AWG 2.0 для старых приложений и роутеров"
      />
      <AccessEditor
        value={d.access}
        onChange={(access) => setD({ ...d, access })}
        servers={servers}
        bindings={bindings}
        services={DEVICE_SERVICES}
        allTitle="Все серверы клиента"
        allHint="новые серверы тоже попадут на устройство"
      />
      {routersOnly.length > 0 && (
        <div className="text-xs text-muted">
          {`AWG только для роутеров: ${routersOnly.join(', ')}`}
        </div>
      )}
      {removed.length > 0 && (
        <Alert tone="info">
          Будет удалено с серверов:
          {removed.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </Alert>
      )}
      {save.error && <Alert tone="bad">{save.error}</Alert>}
      <div className="flex justify-end">
        {/* новое устройство - "Добавить", правка - "Сохранить" и только при изменениях */}
        <Button
          type="submit"
          variant="primary"
          disabled={
            save.busy ||
            (!d.type && !d.name.trim()) ||
            (device !== null &&
              d.name.trim() === device.name &&
              d.type === device.type &&
              d.awg20 === device.awg20 &&
              JSON.stringify(d.access) === JSON.stringify(device.access))
          }
        >
          {device ? 'Сохранить' : 'Добавить'}
        </Button>
      </div>
    </form>
  );
}

/**
 * Доступ клиента к серверам и сервисам. Снятое сверка удаляет с серверов, поэтому сужение - с
 * подтверждением: вернёшь - конфиг AWG и ссылка MTProxy будут новыми.
 */
export function AccessForm({
  access: initial,
  bindings,
  devices,
  onSave,
}: {
  access: GClientAccess;
  bindings: GBinding[];
  devices: GDevice[];
  onSave: (access: GClientAccess) => Promise<void>;
}) {
  const [access, setAccess] = useState(initial);
  const { data: servers } = useQuery({
    queryKey: ['gclient-servers'],
    queryFn: () => api<GServer[]>('/api/gclients/servers'),
  });
  const ask = useConfirm();
  const save = useAction();
  const removes = accessRemoves(bindings, access);
  const label = useServerLabel();
  const removed = [...new Set(removes.map((b) => b.serverId))].map(
    (sid) =>
      `${label(sid, removes.find((b) => b.serverId === sid)?.serverName ?? '')}: ${removes
        .filter((b) => b.serverId === sid)
        .map((b) =>
          pillLabel(
            b,
            devices.find((d) => d.id === b.deviceId),
          ),
        )
        .join(', ')}`,
  );
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void save.run(async () => {
          if (
            removes.length > 0 &&
            !(await ask({
              title: 'Убрать с серверов?',
              text: 'Снятые сервисы будут удалены с серверов. При возврате доступа конфиг AWG и ссылка MTProxy будут новыми.',
              okLabel: 'Убрать',
              danger: true,
            }))
          )
            return;
          await onSave(access);
        });
      }}
    >
      <AccessEditor
        value={access}
        onChange={setAccess}
        servers={servers ?? []}
        bindings={bindings}
      />
      {removed.length > 0 && (
        <Alert tone="info">
          Будет удалено с серверов:
          {removed.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </Alert>
      )}
      {save.error && <Alert tone="bad">{save.error}</Alert>}
      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          disabled={save.busy || JSON.stringify(access) === JSON.stringify(initial)}
        >
          Сохранить
        </Button>
      </div>
    </form>
  );
}
