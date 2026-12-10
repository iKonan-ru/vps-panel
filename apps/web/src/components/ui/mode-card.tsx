import { cn } from '@/lib/cn';
import type { ReactNode } from 'react';

/** Выбор одного из вариантов карточкой: название и пояснение, выбранная - с рамкой акцента. */
export function ModeCard({
  active,
  onClick,
  title,
  text,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  text: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      disabled={disabled}
      className={cn(
        'flex flex-col gap-1 rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        active
          ? 'border-accent bg-accent/10'
          : 'border-border bg-surface-2 enabled:hover:border-muted',
      )}
    >
      <span className="text-sm font-medium">{title}</span>
      <span className="text-xs text-muted">{text}</span>
    </button>
  );
}
