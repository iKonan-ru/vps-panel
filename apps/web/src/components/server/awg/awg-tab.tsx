import { useOwners } from '@/components/owner-link';
import { AddClient, ClientInfo } from '@/components/server/awg/client-dialogs';
import { Instance } from '@/components/server/awg/instance';
import { type AwgStatus, clientTitle } from '@/components/server/awg/model';
import { UninstallBlock } from '@/components/server/uninstall-block';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { LoadState } from '@/components/ui/placeholder';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { serverLock } from '@/lib/servers';
import { useAction } from '@/lib/use-action';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ServerDetail } from '@vps/protocol';
import { Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Вкладка AWG: экземпляры AmneziaWG, их версии и пользователи. */
export function AwgTab({ s }: { s: ServerDetail }) {
  const owner = useOwners(s.id);
  const qc = useQueryClient();
  const online = s.status === 'online';
  const { data, error, isFetching } = useQuery({
    queryKey: ['awg', s.id],
    queryFn: () => api<AwgStatus>(`/api/servers/${s.id}/awg`),
    enabled: online,
    staleTime: 20_000,
  });
  // окно клиента: храним адрес, а клиента берём из свежих данных - после операций он меняется
  const [open, setOpen] = useState<{ container: string; publicKey: string } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const act = useAction();
  // экземпляр, чьи параметры менялись последними: ошибка - в его окне
  const [paramsFor, setParamsFor] = useState<string | null>(null);
  // экземпляр, где последним переключали скрытие в трассировке: ошибка - в его карточке
  const [traceFor, setTraceFor] = useState<string | null>(null);
  const { setError } = act;
  const lock = serverLock(s);
  // ошибка - того окна, где была операция: открыли или закрыли окно клиента - сброс
  // biome-ignore lint/correctness/useExhaustiveDependencies: сброс при смене окна
  useEffect(() => setError(null), [open, adding, setError]);

  /** Операция над клиентом; после неё - свежий статус. null - ошибка (показана в окне). */
  async function exec(
    op: string,
    container: string,
    publicKey?: string,
    name?: string,
    device?: string,
  ) {
    let r = null as { ip?: string; publicKey: string } | null;
    const ok = await act.run(async () => {
      r = await api<{ ip?: string; publicKey: string }>(`/api/servers/${s.id}/awg/exec`, {
        method: 'POST',
        json: { op, container, publicKey, name, device },
      });
      await qc.invalidateQueries({ queryKey: ['awg', s.id] });
    });
    return ok ? r : null;
  }

  if (!online || error || !data) return <LoadState offline={!online} error={error} />;
  const openClient = open
    ? data.instances
        .find((i) => i.container === open.container)
        ?.clients.find((c) => c.publicKey === open.publicKey)
    : undefined;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {data.hostModule && (
          <span className="text-xs text-muted">модуль ядра amneziawg {data.hostModule}</span>
        )}
        <div className="grow" />
        {data.instances.length > 0 && (
          <ButtonLink
            to="/commands/$id"
            params={{ id: 'awg' }}
            search={{ server: s.id, run: undefined, tab: undefined }}
            size="sm"
            variant="ghost"
            label="Новый экземпляр"
            title="Со своей версией, портом и подсетью"
          >
            <Plus className="size-3.5" />
          </ButtonLink>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={isFetching}
          onClick={() => void qc.invalidateQueries({ queryKey: ['awg', s.id] })}
          title="Обновить"
          aria-label="Обновить"
        >
          <RefreshCw className={cn('size-3.5', isFetching && 'animate-spin')} />
        </Button>
      </div>

      {data.instances.length === 0 && (
        <Card className="flex flex-col items-start gap-3 p-6 text-[13px] text-muted">
          AmneziaWG не установлен
          <ButtonLink
            to="/commands/$id"
            params={{ id: 'awg' }}
            search={{ server: s.id, run: undefined, tab: undefined }}
            size="sm"
            label="Установить AWG"
            short="Установить AWG"
          >
            <Plus className="size-3.5" />
          </ButtonLink>
        </Card>
      )}

      {data.instances.map((inst) => (
        <Instance
          key={inst.container}
          inst={inst}
          owner={(key) => owner('awg', key)}
          onClient={(c) => setOpen({ container: inst.container, publicKey: c.publicKey })}
          onAdd={() => setAdding(inst.container)}
          addDisabled={act.busy || lock.busy || isFetching}
          addTitle={lock.reason}
          onSetParams={(profile) => {
            setParamsFor(inst.container);
            setTraceFor(null);
            return act.run(async () => {
              await api(`/api/servers/${s.id}/awg/exec`, {
                method: 'POST',
                json: { op: 'instance.setparams', container: inst.container, profile },
              });
              await qc.invalidateQueries({ queryKey: ['awg', s.id] });
              await qc.invalidateQueries({ queryKey: ['awg-config'] });
            });
          }}
          paramsError={paramsFor === inst.container ? act.error : null}
          onTraceroute={(enabled) => {
            setTraceFor(inst.container);
            setParamsFor(null);
            void act.run(async () => {
              try {
                await api(`/api/servers/${s.id}/awg/traceroute`, {
                  method: 'PUT',
                  json: { container: inst.container, enabled },
                });
              } finally {
                // переключатель - по свежему состоянию агента, и после ошибки тоже
                await qc.invalidateQueries({ queryKey: ['awg', s.id] });
              }
            });
          }}
          traceError={traceFor === inst.container ? act.error : null}
        />
      ))}

      {data.instances.length > 0 && (
        <UninstallBlock
          serverId={s.id}
          kind="amnezia"
          title="AWG"
          loses="Удалятся контейнер экземпляра и все его пользователи: их конфиги перестанут работать."
          disabled={act.busy || lock.busy || isFetching}
          reason={lock.reason}
          each={data.instances.map((inst) => ({
            label: data.instances.length === 1 ? 'Удалить AWG' : `Удалить ${inst.container}`,
            preset: { AWG_CONTAINER: inst.container },
          }))}
        />
      )}

      <Dialog
        open={openClient !== undefined}
        onClose={() => setOpen(null)}
        title={openClient ? clientTitle(openClient) : ''}
      >
        {open && openClient && (
          <ClientInfo
            c={openClient}
            serverId={s.id}
            owner={owner('awg', openClient.publicKey)}
            container={open.container}
            disabled={act.busy || lock.busy}
            reason={lock.reason}
            onOp={async (op, name, device) => {
              const r = await exec(op, open.container, openClient.publicKey, name, device);
              if (r && op === 'client.remove') setOpen(null);
            }}
          />
        )}
        {act.error && <Alert tone="bad">{act.error}</Alert>}
        <div className="flex justify-end">
          <Button onClick={() => setOpen(null)}>Закрыть</Button>
        </div>
      </Dialog>

      <Dialog open={adding !== null} onClose={() => setAdding(null)} title="Новый пользователь AWG">
        <AddClient
          container={adding ?? ''}
          busy={act.busy || lock.busy}
          onSubmit={async (name, device) => {
            const container = adding ?? '';
            const r = await exec('client.add', container, undefined, name, device);
            if (r) {
              setAdding(null);
              setOpen({ container, publicKey: r.publicKey });
            }
          }}
        />
        {act.error && <Alert tone="bad">{act.error}</Alert>}
      </Dialog>
    </>
  );
}
