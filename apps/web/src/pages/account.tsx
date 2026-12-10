import {
  CodesDialog,
  LoginDialog,
  NameDialog,
  PasswordDialog,
  TotpDialog,
} from '@/components/account/account-dialogs';
import type { Account, Security } from '@/components/account/model';
import { MetricCard } from '@/components/server/metric-card';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { useConfirm } from '@/components/ui/confirm';
import { InfoTip } from '@/components/ui/info-tip';
import { Num } from '@/components/ui/num';
import { PageTitle } from '@/components/ui/page-title';
import { Pager, usePaged } from '@/components/ui/pager';
import { Presence } from '@/components/ui/presence';
import { Section } from '@/components/ui/section';
import { TBody, THead, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ago, dateShort } from '@/lib/format';
import { useServers } from '@/lib/servers';
import { useAction } from '@/lib/use-action';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { IdCard, KeyRound, LogOut, Pencil, ShieldCheck, User, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';

function Row({
  icon,
  title,
  value,
  action,
}: {
  icon: ReactNode;
  title: string;
  value: ReactNode;
  action: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-accent">
        {icon}
      </div>
      <div className="min-w-0 grow">
        <div className="text-[13px] font-medium">{title}</div>
        <div className={cn('text-xs text-muted', typeof value === 'string' && 'truncate')}>
          {value}
        </div>
      </div>
      {action}
    </div>
  );
}

/**
 * Аккаунт администратора и безопасность входа. Восстановления пароля нет: сброс - vps-panel admin
 * в консоли сервера.
 */

/** Браузер и система из User-Agent ("Chrome, Windows"); целиком - в подсказке. */
function uaLabel(ua: string): string {
  const browser = (
    [
      [/YaBrowser\//, 'Яндекс Браузер'],
      [/Edg\//, 'Edge'],
      [/OPR\//, 'Opera'],
      [/Firefox\//, 'Firefox'],
      [/Chrome\//, 'Chrome'],
      [/Safari\//, 'Safari'],
    ] as const
  ).find(([re]) => re.test(ua))?.[1];
  const os = (
    [
      [/iPhone|iPad/, 'iOS'],
      [/Android/, 'Android'],
      [/Windows/, 'Windows'],
      [/Mac OS X|Macintosh/, 'macOS'],
      [/Linux/, 'Linux'],
    ] as const
  ).find(([re]) => re.test(ua))?.[1];
  return [browser, os].filter(Boolean).join(', ') || ua || '-';
}

export function AccountPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const ask = useConfirm();
  const logoutAll = useAction();
  const closing = useAction();
  const [dialog, setDialog] = useState<'name' | 'login' | 'password' | 'totp' | 'codes' | null>(
    null,
  );
  const acc = useQuery({ queryKey: ['account'], queryFn: () => api<Account>('/api/account') });
  const sec = useQuery({
    queryKey: ['security'],
    queryFn: () => api<Security>('/api/security'),
    refetchInterval: 60_000,
  });
  const { data: servers } = useServers();
  const panelHost = typeof location !== 'undefined' ? location.hostname : '';
  // баны fail2ban входа в панель - в jail vps-panel её сервера
  const panelServer = servers?.find((s) => s.panelHost);
  const panelJail = panelServer?.audit?.jails.find((j) => j.name === 'vps-panel');
  const a = acc.data;
  const d = sec.data;
  const recent = usePaged(d?.recent ?? []);
  const busy = acc.isFetching || !a;

  async function closeSession(id: string, current: boolean) {
    const ok = await ask({
      title: current ? 'Выйти на этом устройстве?' : 'Закрыть сессию?',
      text: current
        ? 'Это текущая сессия: откроется страница входа.'
        : 'Устройство выйдет из панели.',
      okLabel: current ? 'Выйти' : 'Закрыть',
      danger: true,
    });
    if (!ok) return;
    const done = await closing.run(async () => {
      await api(`/api/account/sessions/${id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['security'] });
    });
    if (done && current) {
      qc.setQueryData(['me'], null);
      await navigate({ to: '/login' });
    }
  }

  return (
    <>
      <PageTitle>Аккаунт</PageTitle>

      <Section
        title="Вход в панель"
        info="Сброс пароля и 2FA только из консоли сервера панели: vps-panel admin password, vps-panel admin 2fa. Все сессии при этом закрываются."
      >
        <Row
          icon={<IdCard className="size-4" />}
          title="Имя"
          value={a ? a.displayName || 'не задано, показывается логин' : '\u2026'}
          action={
            <Button size="sm" disabled={busy} onClick={() => setDialog('name')}>
              <Pencil className="size-3.5" />
              Изменить
            </Button>
          }
        />
        <Row
          icon={<User className="size-4" />}
          title="Логин"
          value={a ? a.login : '\u2026'}
          action={
            <Button size="sm" disabled={busy} onClick={() => setDialog('login')}>
              <Pencil className="size-3.5" />
              Изменить
            </Button>
          }
        />
        <Row
          icon={<KeyRound className="size-4" />}
          title="Пароль"
          value={'\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022'}
          action={
            <Button size="sm" disabled={busy} onClick={() => setDialog('password')}>
              <Pencil className="size-3.5" />
              Изменить
            </Button>
          }
        />
        <Row
          icon={<ShieldCheck className="size-4" />}
          title="Двухфакторная аутентификация"
          value={
            a ? (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Chip tone={a.totpEnabled ? 'ok' : 'warn'}>
                  {a.totpEnabled ? 'включена' : 'не настроена'}
                </Chip>
                <span>
                  резервных кодов: {a.backupCodesLeft}
                  {a.backupCodesLeft <= 2 ? ', пора создать новые' : ''}
                </span>
              </span>
            ) : (
              '\u2026'
            )
          }
          action={
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" disabled={busy} onClick={() => setDialog('codes')}>
                Новые коды
              </Button>
              <Button size="sm" disabled={busy} onClick={() => setDialog('totp')}>
                Перенастроить
              </Button>
            </div>
          }
        />
      </Section>

      {/* окна монтируются при открытии (чистая форма) и закрываются с анимацией - Presence */}
      <Presence value={dialog === 'name' && a}>
        {(acc) => <NameDialog current={acc.displayName} onClose={() => setDialog(null)} />}
      </Presence>
      <Presence value={dialog === 'login' && a}>
        {(acc) => <LoginDialog current={acc.login} onClose={() => setDialog(null)} />}
      </Presence>
      <Presence value={dialog === 'password'}>
        {() => <PasswordDialog onClose={() => setDialog(null)} />}
      </Presence>
      <Presence value={dialog === 'totp'}>
        {() => <TotpDialog onClose={() => setDialog(null)} />}
      </Presence>
      <Presence value={dialog === 'codes'}>
        {() => <CodesDialog onClose={() => setDialog(null)} />}
      </Presence>

      <div className="grid gap-3 sm:grid-cols-3 md:gap-4">
        <MetricCard
          label={
            <span className="flex items-center gap-1">
              Неудачных входов за сутки
              <InfoTip>
                После 5&nbsp;неудачных попыток вход приостанавливается на 15&nbsp;мин. После
                5&nbsp;неудач за 15&nbsp;мин fail2ban банит IP на 1&nbsp;ч.
              </InfoTip>
            </span>
          }
          value={d ? <Num value={d.failed24} /> : '-'}
          tone={(d?.failed24 ?? 0) > 20 ? 'warn' : undefined}
          note={`за 7\u00a0дней: ${d?.failed7d ?? '-'}`}
        />
        <MetricCard
          label="fail2ban: jail vps-panel"
          value={panelJail ? <Num value={panelJail.banned} /> : '-'}
          unit="забанено сейчас"
          tone={(panelJail?.banned ?? 0) > 0 ? 'warn' : undefined}
          note={
            panelJail
              ? `всего банов ${panelJail.totalBanned}, в окне ${panelJail.failed} неудачных`
              : `нет данных: нужен свежий агент на ${panelHost} и включённый jail vps-panel`
          }
        />
        <MetricCard
          label={
            <span className="flex items-center gap-1">
              Активных сессий
              <InfoTip>Выход на всех устройствах закрывает и эту сессию</InfoTip>
            </span>
          }
          value={d ? <Num value={d.sessions.length} /> : '-'}
          note="вместе с этой"
          action={
            <Button
              variant="link"
              className="text-xs"
              disabled={logoutAll.busy}
              title="Выйти на всех устройствах"
              aria-label="Выйти на всех устройствах"
              onClick={async () => {
                const ok = await ask({
                  title: 'Выйти на всех устройствах?',
                  text: 'Все сессии панели закроются, включая эту.',
                  okLabel: 'Выйти везде',
                  danger: true,
                });
                if (!ok) return;
                const done = await logoutAll.run(() =>
                  api('/api/auth/logout-all', { method: 'POST' }),
                );
                if (!done) return;
                qc.setQueryData(['me'], null);
                await navigate({ to: '/login' });
              }}
            >
              <LogOut className="size-3.5 md:size-3" />
              Выйти везде
            </Button>
          }
        >
          {logoutAll.error && <Alert tone="bad">{logoutAll.error}</Alert>}
        </MetricCard>
      </div>

      <Section title="Активные сессии">
        {closing.error && (
          <div className="px-4 pt-3">
            <Alert tone="bad">{closing.error}</Alert>
          </div>
        )}
        <Table>
          <THead>
            <tr>
              <th>Открыта</th>
              {/* на телефоне адрес и браузер - второй строкой под датой, без прокрутки вбок */}
              <th className="max-md:hidden">IP</th>
              <th className="max-md:hidden">Браузер</th>
              <th className="max-md:hidden">Истекает</th>
              <th />
            </tr>
          </THead>
          <TBody>
            {(d?.sessions ?? []).map((s) => (
              <tr key={s.id}>
                <td className="whitespace-nowrap text-muted">
                  {ago(s.createdAt)}
                  {s.current && (
                    <Chip tone="accent" className="ml-2">
                      эта
                    </Chip>
                  )}
                  <div className="mt-0.5 text-xs whitespace-normal md:hidden" title={s.userAgent}>
                    <span className="font-mono text-text">{s.ip}</span> &middot;{' '}
                    {uaLabel(s.userAgent)}
                  </div>
                </td>
                <td className="font-mono max-md:hidden">{s.ip}</td>
                <td className="text-muted max-md:hidden" title={s.userAgent}>
                  {uaLabel(s.userAgent)}
                </td>
                <td className="whitespace-nowrap text-muted max-md:hidden">
                  {dateShort(s.expiresAt)}
                </td>
                <td className="text-right">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    disabled={closing.busy || sec.isFetching}
                    title={s.current ? 'Выйти на этом устройстве' : 'Закрыть сессию'}
                    aria-label={s.current ? 'Выйти на этом устройстве' : 'Закрыть сессию'}
                    onClick={() => void closeSession(s.id, s.current)}
                  >
                    <X className="size-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </TBody>
        </Table>
      </Section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section
          title="Неудачные попытки по IP"
          extra={<span className="text-xs text-muted">за 7&nbsp;дней</span>}
        >
          <Table>
            <THead>
              <tr>
                <th>IP</th>
                <th>Попыток</th>
                <th>Последняя</th>
              </tr>
            </THead>
            <TBody>
              {(d?.topIps ?? []).map((r) => (
                <tr key={r.ip}>
                  <td className="font-mono">{r.ip}</td>
                  <td>{r.n}</td>
                  <td className="text-muted">{ago(r.last)}</td>
                </tr>
              ))}
              {d && d.topIps.length === 0 && (
                <tr>
                  <td colSpan={3} className="text-[13px] text-muted">
                    Неудачных попыток не было
                  </td>
                </tr>
              )}
            </TBody>
          </Table>
        </Section>
        <Section title="Последние попытки входа">
          <Table>
            <THead>
              <tr>
                <th>Когда</th>
                <th>IP</th>
                <th className="max-md:hidden">Логин</th>
                <th>Итог</th>
              </tr>
            </THead>
            <TBody>
              {recent.items.map((r, i) => (
                <tr key={`${r.at}-${i}`}>
                  <td className="whitespace-nowrap text-muted">{ago(r.at)}</td>
                  <td className="font-mono">
                    {r.ip}
                    <div className="font-sans text-xs text-muted md:hidden">{r.login}</div>
                  </td>
                  <td className="max-md:hidden">{r.login}</td>
                  <td>{r.ok ? <Chip tone="ok">вход</Chip> : <Chip tone="bad">отказ</Chip>}</td>
                </tr>
              ))}
              {d && d.recent.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-[13px] text-muted">
                    Попыток пока нет
                  </td>
                </tr>
              )}
            </TBody>
          </Table>
          <Pager {...recent} />
        </Section>
      </div>
    </>
  );
}
