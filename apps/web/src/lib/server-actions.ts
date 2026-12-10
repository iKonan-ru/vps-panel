import { useSyncExternalStore } from 'react';

/**
 * Ход действий сервера, показанный на его странице: один список под вкладками, с какой бы вкладки
 * или из какого окна действие ни запустили. Хранится вне компонентов: переход между вкладками и
 * закрытие окна его не сбрасывают.
 */
export interface ShownAction {
  id: string;
  title: string;
  /** Код завершения; нет - выполняется. */
  code?: number;
  /** Остановить действие (кнопка, пока выполняется). */
  cancel?: () => Promise<unknown>;
  /** Скрыть - только после конца: по выводу страница держит признак "идёт" (useActionRunning). */
  holds?: boolean;
  /** Что сделать по завершении (перечитать данные вкладки). */
  onFinished?: (code: number) => void;
}

const shown = new Map<string, ShownAction[]>();
/** Скрытые: действие из списка активных сервера не возвращается после "Скрыть". */
const hidden = new Set<string>();
const EMPTY: ShownAction[] = [];
const listeners = new Set<() => void>();

function set(serverId: string, list: ShownAction[]) {
  shown.set(serverId, list);
  for (const l of listeners) l();
}

/** Показать ход действия; уже показанное не дублируется, новое - сверху. */
export function showAction(serverId: string, a: Omit<ShownAction, 'code'>) {
  const list = shown.get(serverId) ?? EMPTY;
  if (hidden.has(a.id) || list.some((x) => x.id === a.id)) return;
  set(serverId, [a, ...list]);
}

export function hideAction(serverId: string, id: string) {
  hidden.add(id);
  set(
    serverId,
    (shown.get(serverId) ?? EMPTY).filter((x) => x.id !== id),
  );
}

/** Действие завершилось: код - в список, onFinished - один раз. */
export function finishAction(serverId: string, id: string, code: number) {
  const list = shown.get(serverId) ?? EMPTY;
  const a = list.find((x) => x.id === id);
  if (!a || a.code !== undefined) return;
  set(
    serverId,
    list.map((x) => (x.id === id ? { ...x, code } : x)),
  );
  a.onFinished?.(code);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useShownActions(serverId: string): ShownAction[] {
  return useSyncExternalStore(subscribe, () => shown.get(serverId) ?? EMPTY);
}

/** Своё действие в списке ещё выполняется (кнопки, что его запустили, недоступны). */
export function useActionRunning(serverId: string, id: string | null | undefined): boolean {
  const list = useShownActions(serverId);
  return Boolean(id && list.some((x) => x.id === id && x.code === undefined));
}
