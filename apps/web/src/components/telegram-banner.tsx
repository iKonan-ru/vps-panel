import { Alert } from '@/components/ui/alert';
import { api } from '@/lib/api';
import { uptime } from '@/lib/format';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { TgHealthView } from '@vps/protocol';

function useTgHealth() {
  return useQuery({
    queryKey: ['tg-health'],
    queryFn: () => api<TgHealthView>('/api/notify/telegram/health'),
    refetchInterval: 60_000,
  });
}

/** " уже 15 мин" - сколько не доходит; только что - пусто. */
export function failingFor(since: string | null): string {
  // длительность, а не "когда": ago дальше суток говорит "вчера"
  if (!since) return '';
  const sec = (Date.now() - new Date(since).getTime()) / 1000;
  return sec < 60 ? '' : ` уже ${uptime(sec)}`;
}

/** Плашка, пока уведомления в Telegram не доходят: с какого времени и почему; ведёт в настройки. */
export function TelegramBanner() {
  const { data } = useTgHealth();
  if (!data?.configured || data.ok !== false) return null;
  return (
    <Alert tone="bad">
      {`Уведомления в Telegram не доходят${failingFor(data.failingSince)}`}
      {data.pending > 0 ? `, отложено сообщений: ${data.pending}` : ''}
      {'. '}
      {data.lastError && <span className="break-words">{data.lastError}. </span>}
      <Link to="/settings/$tab" params={{ tab: 'notify' }} className="underline">
        Настройки
      </Link>
    </Alert>
  );
}
