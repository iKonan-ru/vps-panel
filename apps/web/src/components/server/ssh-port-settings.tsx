import { SshPortFields, validSshPort } from '@/components/server/ssh-port-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { showAction } from '@/lib/server-actions';
import { serverLock } from '@/lib/servers';
import { useAction } from '@/lib/use-action';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ServerDetail } from '@vps/protocol';
import { useState } from 'react';

/** Настройка действующего SSH-порта, отдельно от сохранения имени и тегов. */
export function SshPortSettings({
  serverId,
  blocked,
  onBusy,
  onStarted,
}: {
  serverId: string;
  blocked: boolean;
  onBusy: (value: boolean) => void;
  /** Смена запущена: её ход - в списке на странице сервера, окно можно закрыть. */
  onStarted: () => void;
}) {
  const qc = useQueryClient();
  const server = useQuery({
    queryKey: ['servers', serverId],
    queryFn: () => api<ServerDetail>(`/api/servers/${serverId}`),
  });
  const [picking, setPicking] = useState(false);
  const [port, setPort] = useState('');
  const [ready, setReady] = useState(false);
  const op = useAction();
  const disabled =
    blocked ||
    picking ||
    op.busy ||
    server.isFetching ||
    !server.data ||
    server.data.status !== 'online' ||
    serverLock(server.data).busy;
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <p className="font-medium">SSH: порт {server.data?.sshPort ?? '...'}</p>
      <SshPortFields
        serverId={serverId}
        port={port}
        ready={ready}
        disabled={disabled}
        onPort={setPort}
        onReady={setReady}
        onBusy={(value) => {
          setPicking(value);
          onBusy(value);
        }}
      />
      <Button
        variant="primary"
        className="self-end"
        disabled={disabled || !ready || !validSshPort(port)}
        onClick={() =>
          void op.run(async () => {
            onBusy(true);
            try {
              const result = await api<{ actionId: string }>(`/api/servers/${serverId}/ssh-port`, {
                method: 'POST',
                json: { port: Number(port), externalFirewallReady: ready },
              });
              showAction(serverId, {
                id: result.actionId,
                title: 'Смена порта SSH',
                onFinished: () => void qc.invalidateQueries({ queryKey: ['servers'] }),
              });
              onStarted();
            } finally {
              onBusy(false);
            }
          })
        }
      >
        Изменить порт SSH
      </Button>
      {(op.error || server.error) && <Alert tone="bad">{op.error || server.error?.message}</Alert>}
    </div>
  );
}
