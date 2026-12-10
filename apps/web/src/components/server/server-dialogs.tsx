import { InstallAgent } from '@/components/server/install-agent';
import { ServerNameInput } from '@/components/server/server-name-input';
import { SshPortSettings } from '@/components/server/ssh-port-settings';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CopyName } from '@/components/ui/copy-name';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { TagInput } from '@/components/ui/tag-input';
import { actions } from '@/lib/actions';
import { useServers } from '@/lib/servers';
import { useTags } from '@/lib/tags';
import { useAction } from '@/lib/use-action';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';

/** Имя и теги сервера. Монтируется на время открытия (Presence): каждый раз - текущие данные. */
export function EditServerDialog({
  serverId,
  name,
  tags,
  onClose,
}: { serverId: string; name: string; tags: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [sshBusy, setSshBusy] = useState(false);
  const [v, setV] = useState(name);
  const [t, setT] = useState(tags);
  const { data: tagList } = useTags();
  const { data: servers } = useServers();
  const taken = (servers ?? []).filter((x) => x.id !== serverId).map((x) => x.name);
  const save = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await save.run(async () => {
      await actions.patchServer(serverId, { name: v.trim(), tags: t });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['servers'] }),
        qc.invalidateQueries({ queryKey: ['tags'] }),
      ]);
    });
    if (ok) onClose();
  }
  return (
    <Dialog
      open
      onClose={() => {
        if (!save.busy && !sshBusy) onClose();
      }}
      title="Настройки сервера"
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field
          label="Имя сервера"
          htmlFor="ed-name"
          hint="Из имени составляются поддомены панели сервисов: после смены они меняются"
        >
          <ServerNameInput
            id="ed-name"
            value={v}
            onChange={setV}
            taken={taken}
            required
            disabled={save.busy || sshBusy}
          />
        </Field>
        <Field
          label="Теги"
          htmlFor="ed-tags"
          hint={'Цвет, переименование и удаление тегов\u00a0\u2014 в\u00a0настройках'}
        >
          <TagInput
            id="ed-tags"
            value={t}
            onChange={setT}
            tags={tagList}
            disabled={save.busy || sshBusy}
          />
        </Field>
        {save.error && <Alert tone="bad">{save.error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={save.busy || sshBusy}>
            Отмена
          </Button>
          <Button type="submit" variant="primary" disabled={save.busy || sshBusy}>
            Сохранить
          </Button>
        </div>
      </form>
      <SshPortSettings
        serverId={serverId}
        blocked={save.busy}
        onBusy={setSshBusy}
        onStarted={onClose}
      />
    </Dialog>
  );
}

/** Установка агента на сервер; first - агент ещё не подключался. */
export function ReinstallDialog({
  serverId,
  host,
  first,
  open,
  onClose,
}: { serverId: string; host: string; first: boolean; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={first ? 'Установка агента' : 'Переустановка агента'}
      wide
    >
      {!first && <div className="text-sm text-muted">Сервисы на сервере продолжат работать</div>}
      <InstallAgent
        serverId={serverId}
        host={host}
        onDone={() => qc.invalidateQueries({ queryKey: ['servers'] })}
      />
    </Dialog>
  );
}

export function RemoveDialog({
  serverId,
  name,
  open,
  onClose,
}: { serverId: string; name: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [typed, setTyped] = useState('');
  const op = useAction();
  async function go() {
    const ok = await op.run(async () => {
      await actions.deleteServer(serverId);
      // сначала уходим со страницы сервера: перезапрос удалённого сервера (404 с повторами)
      // держал бы окно открытым; потом убираем его из кэша и обновляем список
      await nav({ to: '/' });
    });
    if (!ok) return;
    qc.removeQueries({ queryKey: ['servers', serverId] });
    void qc.invalidateQueries({ queryKey: ['servers'], exact: true });
  }
  return (
    <Dialog open={open} onClose={onClose} title={`Удалить \u00ab${name}\u00bb из панели?`}>
      <div className="text-sm text-muted">
        Журнал и ручные правила firewall удалятся из панели. На самом сервере ничего не изменится.
      </div>
      <Field
        label={
          <>
            Имя для подтверждения: <CopyName name={name} />
          </>
        }
        htmlFor="rm-name"
      >
        <Input
          id="rm-name"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
        />
      </Field>
      {op.error && <Alert tone="bad">{op.error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Отмена</Button>
        <Button variant="danger" disabled={typed !== name || op.busy} onClick={go}>
          Удалить
        </Button>
      </div>
    </Dialog>
  );
}
