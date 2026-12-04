import { ActionOutput } from '@/components/action-output';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { actions } from '@/lib/actions';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useAction } from '@/lib/use-action';
import { useCopy } from '@/lib/use-copy';
import { useQuery } from '@tanstack/react-query';
import { Copy, KeyRound, RotateCcw } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';

type Mode = 'password' | 'key' | 'manual';

/** Установка агента: по SSH паролем, ключом панели (не под root - через sudo) или вручную командой. */
export function InstallAgent({
  serverId,
  host,
  onDone,
}: { serverId: string; host: string; onDone?: (ok: boolean) => void }) {
  const [mode, setMode] = useState<Mode>('password');
  const [user, setUser] = useState('root');
  const [password, setPassword] = useState('');
  const op = useAction();
  const [actionId, setActionId] = useState<string | null>(null);
  const [command, setCommand] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // установка закончилась: до этого "Повторить" не даёт запустить второй установщик поверх
  const [finished, setFinished] = useState(false);
  const [keyReset, setKeyReset] = useState(false);
  const [pending, setPending] = useState<{
    json: Record<string, unknown>;
    fingerprint: string;
  } | null>(null);
  const key = useQuery({
    queryKey: ['panel-ssh-key'],
    queryFn: () => api<{ publicKey: string }>('/api/panel/ssh-key'),
    staleTime: Number.POSITIVE_INFINITY,
  });

  async function start(e: FormEvent) {
    e.preventDefault();
    await op.run(async () => {
      if (mode === 'manual') {
        const r = await actions.registration(serverId);
        setCommand(r.installCommand);
        return;
      }
      const json = mode === 'password' ? { mode, password, user } : { mode, user };
      const r = await api<{ fingerprint: string }>(`/api/servers/${serverId}/ssh-host-key`, {
        method: 'POST',
        json,
      });
      setPending({ json, fingerprint: r.fingerprint });
    });
  }

  async function install() {
    if (!pending) return;
    const auth = pending;
    setPending(null);
    await op.run(async () => {
      const r = await api<{ actionId: string }>(`/api/servers/${serverId}/install`, {
        method: 'POST',
        json: { ...auth.json, fingerprint: auth.fingerprint },
      });
      setPassword('');
      setActionId(r.actionId);
    });
  }

  /** Сервер переустановлен - ключ SSH-хоста другой: забыть старый отпечаток. */
  async function resetHostKey() {
    await op.run(async () => {
      await api(`/api/servers/${serverId}/host-key`, { method: 'DELETE' });
      setKeyReset(true);
    });
  }

  if (actionId) {
    return (
      <div className="flex flex-col gap-3">
        <ActionOutput
          actionId={actionId}
          onFinished={(code) => {
            setFinished(true);
            setFailed(code !== 0);
            onDone?.(code === 0);
          }}
        />
        {op.error && <Alert tone="bad">{op.error}</Alert>}
        {keyReset && (
          <Alert tone="ok">Отпечаток сброшен: при следующей установке запомнится новый ключ</Alert>
        )}
        <div className="flex justify-end gap-2">
          {failed && !keyReset && (
            <Button
              size="sm"
              disabled={op.busy}
              onClick={resetHostKey}
              label="Сбросить отпечаток SSH"
              short="Сбросить отпечаток"
              title="Ключ SSH сменился после переустановки сервера"
            >
              <KeyRound className="size-3.5" />
            </Button>
          )}
          <Button
            size="sm"
            disabled={!finished || op.busy}
            onClick={() => {
              setActionId(null);
              setFinished(false);
              setFailed(false);
              setKeyReset(false);
              op.setError(null);
            }}
            label="Повторить"
            short="Повторить"
          >
            <RotateCcw className="size-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <form onSubmit={start} className="flex flex-col gap-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <ModeCard
            active={mode === 'password'}
            onClick={() => setMode('password')}
            title="Пароль"
            text="Используется один раз и не хранится"
          />
          <ModeCard
            active={mode === 'key'}
            onClick={() => setMode('key')}
            title="Ключ панели"
            text="Ключ панели уже добавлен на сервер"
          />
          <ModeCard
            active={mode === 'manual'}
            onClick={() => setMode('manual')}
            title="Вручную"
            text="Команда для запуска на сервере"
          />
        </div>

        {mode !== 'manual' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Пользователь" htmlFor="inst-user">
              <Input
                id="inst-user"
                autoComplete="off"
                spellCheck={false}
                value={user}
                onChange={(e) => setUser(e.target.value.trim())}
                pattern="[A-Za-z_][A-Za-z0-9_.\-]{0,31}"
                required
              />
            </Field>
            {mode === 'password' && (
              <Field label={<>Пароль для {host}</>} htmlFor="inst-pass">
                <Input
                  id="inst-pass"
                  type="password"
                  autoComplete="off"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </Field>
            )}
          </div>
        )}
        {mode !== 'manual' && user !== 'root' && (
          <div className="text-[13px] text-muted">
            {mode === 'password'
              ? 'Установщик запускается через sudo, этот же пароль используется для sudo.'
              : 'Установщик запускается через sudo: нужен sudo без пароля.'}
          </div>
        )}
        {mode === 'key' && (
          <div className="flex flex-col gap-2 text-[13px]">
            <div className="text-muted">Добавление ключа панели, под {user || 'root'}:</div>
            <pre className="overflow-x-auto console rounded-lg p-3 font-mono text-xs whitespace-pre-wrap break-all">
              {key.data ? keyCommand(key.data.publicKey) : 'Загрузка\u2026'}
            </pre>
            <CopyButton text={key.data ? keyCommand(key.data.publicKey) : ''} />
          </div>
        )}
        {mode === 'manual' && command && (
          <div className="flex flex-col gap-2 text-[13px]">
            <div className="text-muted">
              Под root на сервере. Токен одноразовый, действует 1&nbsp;ч.
            </div>
            <pre className="overflow-x-auto console rounded-lg p-3 font-mono text-xs whitespace-pre-wrap break-all">
              {command}
            </pre>
            <CopyButton text={command} />
          </div>
        )}
        {op.error && <Alert tone="bad">{op.error}</Alert>}
        <div className="flex items-center gap-3">
          <InfoTip>
            Агент ставится systemd-службой. Docker, VPN и firewall не затрагиваются.
          </InfoTip>
          <div className="grow" />
          <Button
            type="submit"
            variant="primary"
            disabled={op.busy || (mode !== 'manual' && !user) || (mode === 'password' && !password)}
          >
            {mode === 'manual'
              ? command
                ? 'Получить новую команду'
                : 'Показать команду'
              : 'Установить'}
          </Button>
        </div>
      </form>
      <Dialog open={pending !== null} onClose={() => setPending(null)} title="Проверка ключа SSH">
        {pending && (
          <div className="flex flex-col gap-4">
            <div className="text-sm text-muted">
              Сверьте отпечаток с тем, что показывает сервер или хостер. Если он не совпадает,
              продолжать нельзя: на адресе может отвечать чужой сервер.
            </div>
            <code className="break-all rounded-md bg-surface-2 p-3 text-xs">
              {pending.fingerprint}
            </code>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setPending(null)}>
                Отмена
              </Button>
              <Button type="button" variant="primary" onClick={install} disabled={op.busy}>
                Отпечаток совпадает
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

/** Команда добавления ключа панели в authorized_keys текущего пользователя. */
function keyCommand(publicKey: string) {
  return `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${publicKey}' >> ~/.ssh/authorized_keys`;
}

function ModeCard({
  active,
  onClick,
  title,
  text,
}: { active: boolean; onClick: () => void; title: string; text: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex flex-col gap-1 rounded-lg border p-3 text-left transition-colors',
        active ? 'border-accent bg-accent/10' : 'border-border bg-surface-2 hover:border-muted',
      )}
    >
      <span className="text-sm font-medium">{title}</span>
      <span className="text-xs text-muted">{text}</span>
    </button>
  );
}

function CopyButton({ text }: { text: string }) {
  const { copied, copy } = useCopy();
  return (
    <div>
      <Button
        size="sm"
        disabled={!text}
        onClick={() => copy(text)}
        label={copied ? 'Скопировано' : 'Скопировать'}
        short={copied ? 'Скопировано' : 'Скопировать'}
      >
        <Copy className="size-3.5" />
      </Button>
    </div>
  );
}
