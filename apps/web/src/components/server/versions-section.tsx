import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Section } from '@/components/ui/section';
import { cn } from '@/lib/cn';
import { ago } from '@/lib/format';
import type { ComponentVersion } from '@vps/protocol';
import { Download, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';

export type Versions<K extends string> = Partial<Record<K, ComponentVersion>>;

/** Блок "Версии" вкладки сервиса: установленная и последняя версии, обновление и его вывод. */
export function VersionsSection<K extends string>({
  rows,
  data,
  checking,
  disabled,
  reason,
  onCheck,
  onUpdate,
  children,
}: {
  /** current - живая версия с сервера, точнее проверки. */
  rows: { kind: K; title: string; current?: string | undefined; hint?: string }[];
  data: Versions<K> | undefined;
  checking: boolean;
  disabled: boolean;
  reason: string | undefined;
  onCheck: () => void;
  onUpdate: (kind: K, latest: string) => void;
  children?: ReactNode;
}) {
  const checkedAt = rows
    .map((r) => data?.[r.kind]?.checkedAt ?? '')
    .sort()
    .pop();
  return (
    <Section
      title="Версии"
      extra={checkedAt && <span className="text-xs text-muted">проверено {ago(checkedAt)}</span>}
      actions={
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={checking || disabled}
          onClick={onCheck}
          title="Проверить обновления"
          aria-label="Проверить обновления"
        >
          <RefreshCw className={cn('size-3.5', checking && 'animate-spin')} />
        </Button>
      }
    >
      {rows.map(({ kind, title, current, hint }) => {
        const v = data?.[kind];
        const installed = current || v?.current || '?';
        return (
          <div
            key={kind}
            className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"
          >
            <div className="min-w-0 grow">
              <div className="font-medium">
                {title}
                {v?.detail && <span className="ml-1.5 text-xs text-muted">{v.detail}</span>}
              </div>
              <div className="text-xs text-muted">
                {!v
                  ? `установлена ${installed}, обновления не проверялись`
                  : `установлена ${installed}${v.latest ? `, последняя ${v.latest}` : ''}`}
              </div>
              {v?.error && (
                <div className="break-words text-xs text-bad">проверка не удалась: {v.error}</div>
              )}
            </div>
            {v?.available ? (
              <Button
                size="sm"
                variant="primary"
                disabled={disabled}
                title={reason ?? hint}
                onClick={() => onUpdate(kind, v.latest)}
              >
                <Download className="size-3.5" />
                Обновить<span className="hidden md:inline"> до {v.latest}</span>
              </Button>
            ) : (
              v && !v.error && <Chip tone="ok">последняя</Chip>
            )}
          </div>
        );
      })}
      {children}
    </Section>
  );
}
