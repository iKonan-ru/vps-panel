import { cn } from '@/lib/cn';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Полоса вкладок; подчёркивание плавно переезжает к выбранной (первый раз - без анимации). */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: { id: T; title: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<{ left: number; width: number; animate: boolean } | null>(null);
  // вкладки не помещаются: затухающий край с той стороны, где есть ещё (иначе "Жу", "Кл" -
  // обрезанная вкладка без признака прокрутки)
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  // выбранная вкладка - в видимой части (открыли по адресу вкладку из конца списка)
  // biome-ignore lint/correctness/useExhaustiveDependencies: выбранная вкладка ищется в DOM - при смене value
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: выбранная вкладка ищется в DOM - пересчёт при смене value и списка
  useLayoutEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el) {
      setLine(null);
      return;
    }
    const place = () =>
      setLine((prev) =>
        prev && prev.left === el.offsetLeft && prev.width === el.offsetWidth
          ? prev
          : { left: el.offsetLeft, width: el.offsetWidth, animate: prev !== null },
      );
    place();
    // ширина вкладки меняется после загрузки шрифта и при смене подписи
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, items]);
  return (
    <div
      ref={list}
      role="tablist"
      onScroll={measure}
      style={
        edges.left || edges.right
          ? {
              maskImage: `linear-gradient(to right, ${edges.left ? 'transparent, #000 32px' : '#000'}, ${edges.right ? '#000 calc(100% - 32px), transparent' : '#000'})`,
            }
          : undefined
      }
      className={cn(
        'relative -mt-1 flex min-w-0 gap-4 overflow-x-auto border-b border-border [scrollbar-width:none] sm:gap-6 [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            'whitespace-nowrap px-0.5 pb-3 text-sm transition-colors',
            value === t.id ? 'text-text' : 'text-muted hover:text-text',
          )}
        >
          {t.title}
        </button>
      ))}
      {line && (
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute bottom-0 h-0.5 rounded-full bg-accent shadow-[0_0_8px_var(--accent)]',
            line.animate &&
              'transition-[left,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          )}
          style={{ left: line.left, width: line.width }}
        />
      )}
    </div>
  );
}
