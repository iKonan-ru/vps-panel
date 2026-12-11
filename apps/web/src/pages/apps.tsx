import { AppLinkButton } from '@/components/app-links';
import { MobileActions } from '@/components/mobile-actions';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-title';
import { Section } from '@/components/ui/section';
import { api } from '@/lib/api';
import { type AppsList, useApps } from '@/lib/apps';
import { cn } from '@/lib/cn';
import { ago } from '@/lib/format';
import { useAction } from '@/lib/use-action';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';

/** Клиентские приложения по сервисам и ОС: ссылки открыть или скопировать для клиента. */
export function AppsPage() {
  const qc = useQueryClient();
  const { data, error } = useApps();
  const op = useAction();

  async function refresh() {
    await op.run(async () => {
      qc.setQueryData(['apps'], await api<AppsList>('/api/apps/refresh', { method: 'POST' }));
    });
  }

  return (
    <>
      {/* кнопка всегда справа; подпись, которой не хватает места, - строкой ниже */}
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 grow flex-wrap items-center gap-x-3 gap-y-1">
          <PageTitle>Приложения</PageTitle>
          {data?.checkedAt && (
            <span className="text-xs text-muted">версии проверены {ago(data.checkedAt)}</span>
          )}
        </div>
        <Button
          size="sm"
          className="max-md:hidden"
          disabled={op.busy}
          onClick={() => void refresh()}
          label="Проверить версии"
        >
          <RefreshCw className={cn('size-3.5', op.busy && 'animate-spin')} />
        </Button>
        <MobileActions>
          <Button
            size="icon"
            variant="ghost"
            disabled={op.busy}
            onClick={() => void refresh()}
            aria-label="Проверить версии"
            title="Проверить версии"
          >
            <RefreshCw className={cn('size-4', op.busy && 'animate-spin')} />
          </Button>
        </MobileActions>
      </div>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {op.error && <Alert tone="bad">{op.error}</Alert>}
      {data?.apps.map((app) => (
        <Section
          key={app.id}
          title={app.name}
          extra={<span className="text-xs text-muted">{app.purpose}</span>}
        >
          {/* платформа - колонкой слева (на телефоне - над ссылками), ссылки - одной ширины
              (на телефоне - по тексту, не уже 160px), пояснение - под своей кнопкой и ширину
              ей не задаёт: ряды не скачут */}
          {app.platforms.map((p) => (
            <div
              key={p.os}
              className="grid gap-x-4 gap-y-2 border-b border-border px-4 py-3 last:border-b-0 md:grid-cols-[112px_minmax(0,1fr)]"
            >
              <div className="text-[13px] font-medium md:pt-1.5">{p.title}</div>
              <div className="flex flex-wrap gap-x-2 gap-y-2.5">
                {p.links.map((l) => (
                  <div key={l.url} className="flex min-w-40 max-w-full flex-col gap-1 sm:w-60">
                    <AppLinkButton link={l} wide />
                    {l.note && <span className="w-0 min-w-full text-xs text-muted">{l.note}</span>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </Section>
      ))}
    </>
  );
}
