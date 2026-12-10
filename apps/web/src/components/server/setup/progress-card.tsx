import { ActionCard } from '@/components/action-output';
import { Button, ButtonLink } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Section } from '@/components/ui/section';
import { cn } from '@/lib/cn';
import { dateTime } from '@/lib/format';
import type { SetupProgress, SetupStepState } from '@vps/protocol';
import {
  ArrowRight,
  ChevronDown,
  Circle,
  CircleCheck,
  CircleMinus,
  CircleX,
  LoaderCircle,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import { useState } from 'react';

/** Значок состояния шага: все одной ширины, названия шагов - на одной линии. */
const ICON: Record<SetupStepState, { icon: typeof Circle; className: string; label: string }> = {
  pending: { icon: Circle, className: 'text-muted/60', label: 'ждёт' },
  running: { icon: LoaderCircle, className: 'animate-spin text-accent', label: 'выполняется' },
  done: { icon: CircleCheck, className: 'text-ok', label: 'готово' },
  skipped: { icon: CircleMinus, className: 'text-muted', label: 'пропущен' },
  failed: { icon: CircleX, className: 'text-bad', label: 'ошибка' },
};

/**
 * Ход последней настройки вместо формы: итог, шаги, вывод. Остановилась на ошибке - продолжить с
 * упавшего шага или вернуться к параметрам; завершена - к серверу или настроить заново.
 */
export function ProgressCard({
  serverId,
  progress,
  disabled,
  title,
  onContinue,
  onEdit,
}: {
  serverId: string;
  progress: SetupProgress;
  /** Продолжить нельзя (идёт действие, не заполнены пароли...). */
  disabled: boolean;
  /** Почему нельзя; иначе подсказка кнопки - с какого шага. */
  title: string | undefined;
  onContinue: (fromStep: string) => void;
  /** К форме: поменять параметры (после ошибки) или настроить заново. */
  onEdit: () => void;
}) {
  const [showOutput, setShowOutput] = useState(false);
  const running = !progress.finishedAt;
  const failed = progress.finishedAt ? progress.steps.find((x) => x.state === 'failed') : undefined;
  const done = progress.steps.filter((x) => x.state === 'done').length;
  const buttons = running ? null : failed ? (
    <>
      <Button size="sm" onClick={onEdit} label="Изменить параметры" short="Параметры">
        <Pencil className="size-3.5" />
      </Button>
      <Button
        size="sm"
        variant="primary"
        disabled={disabled}
        title={title ?? `Продолжить с шага \u00ab${failed.title}\u00bb`}
        onClick={() => onContinue(failed.id)}
        label="Продолжить"
        short="Продолжить"
      >
        <RotateCcw className="size-3.5" />
      </Button>
    </>
  ) : (
    <>
      <Button size="sm" onClick={onEdit} label="Настроить заново" short="Заново">
        <RotateCcw className="size-3.5" />
      </Button>
      <ButtonLink to="/servers/$id" params={{ id: serverId }} size="sm" variant="primary">
        К серверу
        <ArrowRight className="size-3.5" />
      </ButtonLink>
    </>
  );
  return (
    <Section
      title="Ход настройки"
      extraBelow
      extra={
        <>
          {running ? (
            <Chip tone="accent" dot pulse>
              выполняется
            </Chip>
          ) : failed ? (
            <Chip tone="bad">ошибка</Chip>
          ) : (
            <Chip tone="ok">готово</Chip>
          )}
          <span className="text-xs text-muted">
            {progress.finishedAt ? (
              <>
                {dateTime(progress.startedAt)}&nbsp;&ndash; {dateTime(progress.finishedAt)}
              </>
            ) : (
              `с ${dateTime(progress.startedAt)}, шагов готово ${done} из ${progress.steps.length}`
            )}
          </span>
        </>
      }
      // на телефоне кнопки - строкой под шагами во всю ширину: в шапке рядом с заголовком им
      // тесно, и "Ход настройки" переносился
      actions={buttons && <div className="flex gap-2 max-md:hidden">{buttons}</div>}
    >
      <ol className="flex flex-col gap-2 px-4 py-3 text-[13px]">
        {progress.steps.map((x) => {
          const st = ICON[x.state];
          const Icon = st.icon;
          return (
            <li key={x.id} className="flex items-start gap-2.5">
              <Icon className={cn('mt-px size-4 shrink-0', st.className)} aria-label={st.label} />
              <div className="min-w-0">
                <span
                  className={x.state === 'pending' || x.state === 'skipped' ? 'text-muted' : ''}
                >
                  {x.title}
                </span>
                {x.state === 'skipped' && (
                  <span className="text-xs text-muted"> &middot; пропущен</span>
                )}
                {x.note && (
                  <div className={x.state === 'failed' ? 'text-xs text-bad' : 'text-xs text-muted'}>
                    {x.note}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {buttons && (
        <div className="flex gap-2 border-t border-border px-4 py-3 md:hidden [&>*]:flex-1">
          {buttons}
        </div>
      )}
      <div className="border-t border-border px-4 py-3">
        {running || showOutput ? (
          <ActionCard bare status={false} title={null} actionId={progress.actionId} />
        ) : (
          <button
            type="button"
            className="inline-flex w-fit items-center gap-1 text-xs text-accent"
            onClick={() => setShowOutput(true)}
          >
            <ChevronDown className="size-3.5" />
            Показать вывод
          </button>
        )}
      </div>
    </Section>
  );
}
