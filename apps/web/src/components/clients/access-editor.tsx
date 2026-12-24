import { ServerOrigin } from '@/components/server-origin';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/cn';
import {
  SERVICES as CATALOG,
  type GBinding,
  type GClientAccess,
  type GServer,
  type GService,
  accessAllows,
} from '@vps/protocol';
import { Check } from 'lucide-react';

/** Сервисы в доступе клиента: ключ привязки и как сервис называется у клиентов. */
export const SERVICES: { id: GService; title: string }[] = CATALOG.map((s) => ({
  id: s.binding,
  title: s.clientTitle,
}));

/** Сервис установлен на сервере (по последнему снимку). */
const installed = (s: GServer, service: GService) => s[service];

/** Серверы, которые на деле участвуют в глобальных клиентах. */
const accessServers = (servers: GServer[]) => servers.filter((s) => s.active);

export { accessAllows };

/** Привязки, которые сверка уберёт с серверов при новом доступе. */
export function accessRemoves(bindings: GBinding[], access: GClientAccess): GBinding[] {
  return bindings.filter((b) => !accessAllows(access, b.serverId, b.service));
}

/**
 * Доступ клиента или устройства: всё, включая новое, или выбор по серверам (и сервисов, которых
 * ещё нет). services - какие сервисы показывать (у устройства - только сервисы на устройство).
 */
export function AccessEditor({
  value,
  onChange,
  servers,
  bindings = [],
  services: only,
  allTitle = 'Все серверы и сервисы',
  allHint = 'новые серверы и сервисы тоже попадут к клиенту',
}: {
  value: GClientAccess;
  onChange: (v: GClientAccess) => void;
  servers: GServer[];
  /** Уже заведённое у клиента: при переходе на выборочный доступ остаётся отмеченным. */
  bindings?: GBinding[];
  services?: GService[];
  allTitle?: string;
  allHint?: string;
}) {
  const shown = SERVICES.filter((x) => !only || only.includes(x.id));
  const list = accessServers(servers);
  // установленное и уже заведённое: снимаешь лишнее, а не теряешь то, чего на сервере сейчас
  // нет (переустановка)
  const preset = (s: GServer) =>
    shown
      .map((x) => x.id)
      .filter(
        (id) => installed(s, id) || bindings.some((b) => b.serverId === s.id && b.service === id),
      );
  const setServer = (serverId: string, services: GService[]) => {
    const cur = value ?? [];
    onChange([...cur.filter((a) => a.serverId !== serverId), { serverId, services }]);
  };
  const selected = (s: GServer) => shown.filter((x) => accessAllows(value, s.id, x.id));
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-start gap-3 rounded-lg border border-border p-3">
        <div className="min-w-0 grow">
          <div className="text-sm font-medium">{allTitle}</div>
          <div className="text-xs text-muted">
            {value === null ? allHint : 'новые серверы и сервисы не добавятся'}
          </div>
        </div>
        <Switch
          checked={value === null}
          onChange={() =>
            onChange(
              value === null ? list.map((s) => ({ serverId: s.id, services: preset(s) })) : null,
            )
          }
          label={allTitle}
        />
      </div>
      {value !== null && list.length === 0 && (
        <div className="text-[13px] text-muted">Нет серверов для клиентов</div>
      )}
      {value !== null &&
        list.map((s) => {
          const on = selected(s).map((x) => x.id);
          const missing = shown.filter((x) => !installed(s, x.id));
          // на сервере с сервисами выбор отсутствующего панель сама снимает через 30 минут
          const empty = !SERVICES.some((x) => installed(s, x.id));
          return (
            <div key={s.id} className="flex flex-col gap-2.5 rounded-lg border border-border p-3">
              <div className="flex items-center gap-3">
                <div className="flex min-w-0 grow items-baseline gap-2">
                  <span className="truncate text-sm font-medium">{s.name}</span>
                  <ServerOrigin id={s.id} />
                </div>
                <Switch
                  checked={on.length > 0}
                  onChange={() => {
                    // весь сервер: выключить - ничего, включить - установленное и заведённое,
                    // а на пустом сервере (переустановка) - всё
                    const next = preset(s);
                    setServer(
                      s.id,
                      on.length > 0 ? [] : next.length ? next : shown.map((x) => x.id),
                    );
                  }}
                  label={`${s.name}: весь сервер`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {shown.map((x) => {
                  const active = on.includes(x.id);
                  const absent = !installed(s, x.id);
                  return (
                    <Button
                      key={x.id}
                      type="button"
                      variant={active ? 'primary' : 'default'}
                      aria-pressed={active}
                      // уже выбранное снять можно: доступ мог остаться с прошлой установки
                      disabled={absent && !active}
                      title={absent ? `${x.title}: нет на сервере` : undefined}
                      className={cn('justify-center', absent && 'border-dashed')}
                      onClick={() =>
                        setServer(s.id, active ? on.filter((id) => id !== x.id) : [...on, x.id])
                      }
                    >
                      {active && <Check className="size-4" />}
                      {x.title}
                    </Button>
                  );
                })}
              </div>
              {missing.length > 0 && (
                <div className="text-xs text-muted">
                  {`Нет на сервере: ${missing.map((x) => x.title).join(', ')}`}
                  {empty &&
                    missing.some((x) => on.includes(x.id)) &&
                    '; выбранные добавятся после установки'}
                </div>
              )}
            </div>
          );
        })}
    </div>
  );
}
