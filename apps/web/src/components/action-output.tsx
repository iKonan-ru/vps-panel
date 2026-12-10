import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Section } from '@/components/ui/section';
import { ApiError, api } from '@/lib/api';
import { cap } from '@/lib/format';
import { subscribe } from '@/lib/live';
import { useAction } from '@/lib/use-action';
import { Square, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

interface ActionRow {
  id: string;
  kind: string;
  output: string;
  exitCode: number | null;
  finishedAt: string | null;
}

/** Итог действия: выполняется, успех или ошибка (с кодом - withCode). */
export function ActionStatusChip({
  finishedAt,
  exitCode,
  withCode,
}: { finishedAt: string | null; exitCode: number | null; withCode?: boolean }) {
  if (finishedAt === null)
    return (
      <Chip tone="accent" dot pulse>
        выполняется
      </Chip>
    );
  if (exitCode === 0) return <Chip tone="ok">успех</Chip>;
  return <Chip tone="bad">{withCode ? `ошибка (код ${exitCode})` : 'ошибка'}</Chip>;
}

/** Вывод действия: то, что уже в базе, плюс стрим по websocket; done - код завершения. */
function useActionStream(actionId: string, onFinished: ((exitCode: number) => void) | undefined) {
  const [text, setText] = useState('');
  const [done, setDone] = useState<number | null>(null);
  // вывод не прочитан: действия нет в журнале (404) или ошибка запроса
  const [loadError, setLoadError] = useState<{ missing: boolean; text: string } | null>(null);
  // колбэк в ref: новая функция при каждом рендере не должна переподписывать поток
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => {
    let alive = true;
    let reported = false;
    setText('');
    setDone(null);
    setLoadError(null);
    // итог - один раз: из события или из базы, если действие кончилось до открытия
    const finish = (code: number) => {
      setDone(code);
      if (reported) return;
      reported = true;
      finished.current?.(code);
    };
    const load = () =>
      api<ActionRow>(`/api/actions/${actionId}`)
        .then((a) => {
          if (!alive) return;
          setLoadError(null);
          setText((t) => (t.length > a.output.length ? t : a.output));
          if (a.finishedAt && a.exitCode !== null) finish(a.exitCode);
        })
        .catch((e: Error) => {
          if (!alive) return;
          const missing = e instanceof ApiError && e.status === 404;
          setLoadError({
            missing,
            text: missing ? 'Действие не найдено в журнале' : cap(e.message),
          });
          // конца не будет: без итога ждущие его кнопки остались бы заблокированными, а "Скрыть"
          // у действия, что держит страницу (holds), не появилось бы
          if (missing) finish(-1);
        });
    const un = subscribe((ev) => {
      // сокет переподключился: события за время обрыва (в том числе конец) потеряны
      if (ev.type === 'hello') return void load();
      if (ev.actionId !== actionId) return;
      if (ev.type === 'action.stream' && ev.chunk) setText((t) => t + ev.chunk);
      if (ev.type === 'action.finished' && typeof ev.exitCode === 'number') finish(ev.exitCode);
    });
    void load();
    return () => {
      alive = false;
      un();
    };
  }, [actionId]);
  return { text, done, loadError };
}

/**
 * Ход действия - один вид везде: шапка (название, итог, кнопки), под ней вывод. bare - без своей
 * карточки (в окне, в ходе настройки); title null - только итог (заголовок у окна).
 */
export function ActionCard({
  actionId,
  title,
  onFinished,
  onHide,
  cancel,
  actions,
  tall,
  bare,
  status = true,
  children,
}: {
  actionId: string;
  title: ReactNode;
  onFinished?: ((exitCode: number) => void) | undefined;
  /** Кнопка "Скрыть": действие продолжится, если ещё выполняется. */
  onHide?: (() => void) | undefined;
  /** Кнопка "Остановить", пока выполняется. */
  cancel?: (() => Promise<unknown>) | undefined;
  /** Свои кнопки справа (перед "Скрыть"). */
  actions?: ReactNode;
  tall?: boolean;
  bare?: boolean;
  /** Итог в шапке; false - его показывает своя шапка (ход настройки). */
  status?: boolean;
  /** Под выводом: итог для человека, переход дальше. */
  children?: ReactNode;
}) {
  const { text, done, loadError } = useActionStream(actionId, onFinished);
  const stop = useAction();
  const box = useRef<HTMLPreElement>(null);
  // за концом вывода следим, только пока не прокрутили вверх: иначе каждый кусок сбрасывал бы
  // прокрутку вниз и начало было бы не прочитать
  const follow = useRef(true);
  const onScroll = () => {
    const el = box.current;
    if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: прокрутка вниз при каждом новом куске текста
  useEffect(() => {
    if (follow.current) box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [text]);

  const chip = !status ? null : loadError?.missing ? (
    <Chip>вывод недоступен</Chip>
  ) : (
    <ActionStatusChip finishedAt={done === null ? null : 'done'} exitCode={done} withCode />
  );
  const buttons = (
    <>
      {actions}
      {cancel && done === null && !loadError?.missing && (
        <Button
          size="sm"
          variant="danger"
          disabled={stop.busy}
          onClick={() => void stop.run(cancel)}
          label="Остановить"
        >
          <Square className="size-3.5" />
        </Button>
      )}
      {onHide && (
        <Button
          size="sm"
          onClick={onHide}
          title={done === null ? 'Действие продолжится' : undefined}
          label="Скрыть"
        >
          <X className="size-3.5" />
        </Button>
      )}
    </>
  );
  const body = (
    <>
      <pre
        ref={box}
        onScroll={onScroll}
        className={`${tall ? 'max-h-[70vh] min-h-[320px]' : 'max-h-[50vh] min-h-[160px]'} ${done === 0 ? 'console-ok' : ''} min-w-0 overflow-auto console rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]`}
      >
        {text ? (
          renderAnsi(text)
        ) : loadError ? (
          <span className="text-[#ff6b68]">{loadError.text}</span>
        ) : (
          <span className="text-[#8b95a3]">Ожидание вывода&hellip;</span>
        )}
      </pre>
      {stop.error && <Alert tone="bad">Не удалось остановить: {stop.error}</Alert>}
      {children}
    </>
  );
  if (bare)
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {(title || chip || actions || cancel || onHide) && (
          <div className="flex min-h-7.5 flex-wrap items-center gap-2.5">
            {title && <div className="font-semibold">{title}</div>}
            {chip}
            <div className="grow" />
            {buttons}
          </div>
        )}
        {body}
      </div>
    );
  return (
    <Section title={title} extra={chip} actions={buttons}>
      <div className="flex flex-col gap-3 p-4">{body}</div>
    </Section>
  );
}

/** Цвета ANSI 30-37 и 90-97 - своя палитра под тёмный фон .console, одна для обеих тем. */
const ansiColors: Record<number, string> = {
  30: 'text-[#8b95a3]',
  31: 'text-[#ff6b68]',
  32: 'text-[#3ecf8e]',
  33: 'text-[#f2b544]',
  34: 'text-[#6ea8ff]',
  35: 'text-[#c792ea]',
  36: 'text-[#5fd7e8]',
  37: 'text-[#f5f7fa]',
  90: 'text-[#8b95a3]',
  91: 'text-[#ff6b68]',
  92: 'text-[#3ecf8e]',
  93: 'text-[#f2b544]',
  94: 'text-[#6ea8ff]',
  95: 'text-[#c792ea]',
  96: 'text-[#5fd7e8]',
  97: 'text-[#f5f7fa]',
};

/** ANSI-коды - в цветные span-ы; \r без \n (прогресс-бары) оставляет последний вариант строки. */
function renderAnsi(text: string) {
  const lines = text.split('\n').map((l) => {
    const parts = l.split('\r');
    return parts.length > 1 ? parts[parts.length - 1] || parts[parts.length - 2] || '' : l;
  });
  const out: React.ReactNode[] = [];
  let cls = '';
  let bold = false;
  let key = 0;
  const re = new RegExp(`${String.fromCharCode(27)}\\[([0-9;?]*)([A-Za-z])`, 'g');
  const src = lines.join('\n');
  let last = 0;
  const push = (chunk: string) => {
    if (!chunk) return;
    const className = `${cls} ${bold ? 'font-semibold' : ''}`.trim();
    out.push(
      className ? (
        <span key={key++} className={className}>
          {chunk}
        </span>
      ) : (
        chunk
      ),
    );
  };
  for (const m of src.matchAll(re)) {
    push(src.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    if (m[2] !== 'm') continue; // не SGR: курсор, очистка строки и т.п.
    for (const code of (m[1] || '0').split(';').map(Number)) {
      if (code === 0) {
        cls = '';
        bold = false;
      } else if (code === 1) bold = true;
      else if (code === 22) bold = false;
      else if (code === 39) cls = '';
      else if (ansiColors[code]) cls = ansiColors[code];
    }
  }
  push(src.slice(last));
  return out;
}
