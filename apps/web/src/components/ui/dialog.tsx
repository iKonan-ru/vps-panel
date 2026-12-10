import { Button } from '@/components/ui/button';
import { useClosing } from '@/components/ui/presence';
import { cn } from '@/lib/cn';
import { usePresence } from '@/lib/use-presence';
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

/** Открытые окна по порядку: Esc закрывает только верхнее (подтверждение поверх окна). */
const stack: symbol[] = [];

/**
 * Модальное окно; на телефоне - нижняя панель во всю ширину. Esc и клик по затемнению закрывают. Закрывается с анимацией: пока она идёт,
 * окно показывает последние заголовок и содержимое (родитель обычно уже стёр данные окна) и не
 * принимает ни кликов, ни фокуса.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  wide,
}: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  // окно внутри закрывающегося Presence (смонтировано только на время открытия) - уже закрыто
  const closingParent = useClosing();
  const isOpen = open && !closingParent;
  // колбэк в ref: новая функция при перерисовке не должна поднимать окно наверх стека
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!isOpen) return;
    const me = Symbol();
    stack.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stack[stack.length - 1] === me) close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(me), 1);
    };
  }, [isOpen]);
  const { shown, closing } = usePresence(isOpen);
  const last = useRef({ title, children });
  if (isOpen) last.current = { title, children };
  if (!shown) return null;
  const view = last.current;
  return (
    <div
      className={cn(
        'fixed inset-0 z-30 flex items-start justify-center overflow-y-auto bg-black/45 p-4 pt-[8vh] backdrop-blur-[3px]',
        // телефон: панель снизу, своя прокрутка содержимого, шапка с крестиком на месте
        'max-md:items-end max-md:overflow-hidden max-md:p-0 max-md:pt-[calc(env(safe-area-inset-top)+24px)]',
        closing ? 'pointer-events-none animate-fade-out' : 'animate-fade-in',
      )}
      role="presentation"
      inert={closing}
    >
      <button
        type="button"
        className="fixed inset-0 cursor-default"
        aria-label="Закрыть"
        onClick={onClose}
      />
      {/* biome-ignore lint/a11y/useSemanticElements: нативный dialog не даёт управлять затемнением и стилями единообразно */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={view.title}
        className={cn(
          'glass-strong relative z-10 w-full rounded-xl border shadow-2xl',
          'max-md:flex max-md:max-h-full max-md:flex-col max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0',
          closing
            ? 'animate-pop-out max-md:animate-sheet-out'
            : 'animate-pop-in max-md:animate-sheet-in',
          wide ? 'max-w-[900px]' : 'max-w-[560px]',
        )}
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-[var(--glass-border)] px-5 py-3.5 max-md:px-4 max-md:py-2.5">
          <div className="font-semibold">{view.title}</div>
          <div className="grow" />
          <Button size="icon" variant="ghost" aria-label="Закрыть" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>
        <div className="flex flex-col gap-4 p-5 max-md:min-h-0 max-md:overflow-y-auto max-md:p-4 max-md:pb-[calc(env(safe-area-inset-bottom)+16px)]">
          {view.children}
        </div>
      </div>
    </div>
  );
}
