import { Breadcrumbs } from '@/components/breadcrumbs';
import { ParamField, ParamFields } from '@/components/command-run/param-field';
import { ProgressCard } from '@/components/server/setup/progress-card';
import {
  type SetupSearch,
  SourceCard,
  sameSource,
  wipeOf,
} from '@/components/server/setup/source-card';
import { SshPortFields } from '@/components/server/ssh-port-fields';
import { PortField } from '@/components/server/xui-inbound-fields';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageTitle } from '@/components/ui/page-title';
import { Section } from '@/components/ui/section';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { isSecretParam, secretsMissing, useCommands, visibleParams } from '@/lib/commands';
import { plural } from '@/lib/format';
import { subscribe } from '@/lib/live';
import { serverLock, useServer } from '@/lib/servers';
import { useAction } from '@/lib/use-action';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type {
  CommandInfo,
  SetupCheck,
  SetupMode,
  SetupPlan,
  SetupProgress,
  SetupStep,
  SetupStepKind,
} from '@vps/protocol';
import { ChevronDown, Play, RotateCcw, Server } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** Поля команд, которые настройка задаёт сама: экземпляр AWG и поведение при уже стоящем. */
const HIDDEN = new Set(['AWG_INSTANCE', 'AWG_REPLACE']);

/** Поля шага: ответы команды каталога или свои (inbound-ы, адрес для клиентов). */
function StepFields({
  serverId,
  canPickPort,
  step,
  cmd,
  disabled,
  set,
  expanded,
  toggle,
  onBusy,
}: {
  serverId: string;
  /** Свободный порт подбирает 3X-UI сервера: кнопка - только если она уже стоит. */
  canPickPort: boolean;
  step: SetupStep;
  cmd: CommandInfo | undefined;
  disabled: boolean;
  set: (name: string, value: string) => void;
  /** Все параметры команды; свёрнуто - только пароли (их нужно ввести). */
  expanded: boolean;
  toggle: () => void;
  onBusy: (value: boolean) => void;
}) {
  const a = step.answers ?? {};
  if (step.kind === 'ssh-port')
    return (
      <SshPortFields
        serverId={serverId}
        port={a.PORT ?? ''}
        ready={a.FIREWALL_READY === '1'}
        onBusy={onBusy}
        disabled={disabled}
        onPort={(v) => set('PORT', v)}
        onReady={(v) => set('FIREWALL_READY', v ? '1' : '')}
      />
    );
  if (step.kind === 'client-host')
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Имя"
          htmlFor="setup-client-host"
          hint={<>A-запись на IP сервера; пусто&nbsp;&mdash; клиенты получат IP</>}
        >
          <div className="flex flex-col gap-1.5">
            <Input
              id="setup-client-host"
              value={a.NAME ?? ''}
              placeholder={step.suggest || 'srv.example.com'}
              disabled={disabled}
              onChange={(e) => set('NAME', e.target.value.trim().toLowerCase())}
            />
            {step.suggest && !a.NAME && (
              <Button
                variant="link"
                className="w-fit text-xs"
                disabled={disabled}
                onClick={() => set('NAME', step.suggest ?? '')}
              >
                Подставить {step.suggest}
              </Button>
            )}
          </div>
        </Field>
      </div>
    );
  if (step.kind === 'inbounds')
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            ['RAW', 'RAW_PORT', 'VLESS RAW'],
            ['XHTTP', 'XHTTP_PORT', 'XHTTP'],
          ] as const
        ).map(([flag, port, label], i, all) => (
          <div key={flag} className="flex flex-col gap-1.5">
            <Checkbox
              label={label}
              checked={Boolean(a[flag])}
              disabled={disabled}
              onChange={(e) => set(flag, e.target.checked ? '1' : '')}
            />
            <PortField
              id={`setup-${port}`}
              serverId={serverId}
              value={a[port] ?? ''}
              onChange={(v) => set(port, v)}
              disabled={disabled || !a[flag]}
              pick={canPickPort}
              // соседний порт шага занят им самим
              avoid={all.filter((_, j) => j !== i).map(([, other]) => Number(a[other]) || 0)}
            />
          </div>
        ))}
      </div>
    );
  if (step.kind !== 'service' || !cmd) return null;
  // дополнительный AWG: версия; порт и подсеть - из копии или подберутся при запуске
  if (step.id.startsWith('awg-extra')) {
    if (step.locked)
      return (
        <div className="text-xs text-muted">
          версия {a.AWG_VERSION}, порт UDP {a.AWG_SERVER_PORT}
        </div>
      );
    const p = cmd.params.find((x) => x.name === 'AWG_VERSION');
    return p ? (
      <div className="grid gap-3 sm:grid-cols-2">
        <ParamField
          p={p}
          idPrefix={step.id}
          value={a.AWG_VERSION ?? ''}
          onChange={(v) => set('AWG_VERSION', v)}
          awgContainers={[]}
        />
        <div className="self-end pb-2 text-xs text-muted">порт и подсеть подберутся сами</div>
      </div>
    ) : null;
  }
  const all = visibleParams(cmd.params, a).filter(
    (p) =>
      !HIDDEN.has(p.name) &&
      // данные из копии заменят пароли установщика
      !(step.fromBackup && (p.type === 'password' || p.secret)),
  );
  const params = expanded ? all : all.filter(isSecretParam);
  const more = all.length - all.filter(isSecretParam).length;
  return (
    <div className="flex flex-col gap-2">
      {params.length > 0 && (
        <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-2">
          <ParamFields
            params={params}
            answers={a}
            onChange={set}
            awgContainers={[]}
            idPrefix={step.id}
            generate
          />
        </fieldset>
      )}
      {more > 0 && (
        <button
          type="button"
          className="inline-flex w-fit items-center gap-1 text-xs text-accent"
          onClick={toggle}
        >
          <ChevronDown className={expanded ? 'size-3.5 rotate-180' : 'size-3.5'} />
          {expanded ? 'Свернуть параметры' : `Параметры: ${more}`}
        </button>
      )}
    </div>
  );
}

/** Что делать с уже стоящим сервисом. */
const MODE_LABEL: Record<SetupMode, string> = {
  keep: 'Оставить, данные из копии',
  reinstall: 'Переустановить',
  skip: 'Не трогать',
  remove: '',
  delete: '',
};

/** Что делать со старым сервером после переноса. */
const RETIRE_LABEL: Partial<Record<SetupMode, string>> = {
  remove: 'Снять с него сервисы и агента, удалить из панели',
  delete: 'Только удалить из панели (сервер не трогать)',
  keep: 'Оставить в панели, записи клиентов снять',
};

/** Группы шагов на экране; запуск идёт в порядке плана, группы - только для показа. */
type Group = 'services' | 'network' | 'data' | 'system';
const GROUP_OF: Record<SetupStepKind, Group> = {
  service: 'services',
  'client-host': 'network',
  inbounds: 'network',
  'ssh-port': 'network',
  wipe: 'data',
  snapshot: 'data',
  restore: 'data',
  migrate: 'data',
  retire: 'data',
  key: 'system',
  baseline: 'system',
  upgrade: 'system',
  gclients: 'system',
  reboot: 'system',
  reach: 'system',
};
const GROUPS: { id: Group; title: string; info?: string }[] = [
  { id: 'services', title: 'Сервисы' },
  { id: 'network', title: 'Сеть' },
  { id: 'data', title: 'Данные', info: 'Копия, очистка и перенос клиентов' },
  {
    id: 'system',
    title: 'Система',
    info: 'Служебные шаги: обычно их не меняют',
  },
];

const scrollToStep = (id: string) =>
  document.getElementById(`step-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

/** Ссылки на шаги через запятую: по нажатию - прокрутка к шагу. */
function StepLinks({ steps, onOpen }: { steps: SetupStep[]; onOpen: (id: string) => void }) {
  return steps.map((x, i) => (
    <span key={x.id}>
      {i > 0 && ', '}
      <button type="button" className="underline underline-offset-2" onClick={() => onOpen(x.id)}>
        {x.title}
      </button>
    </span>
  ));
}

/**
 * Настройка сервера в один клик: шаги по группам (по умолчанию отмечено всё, чего на сервере нет),
 * запуск одним действием из нижней панели, ход по шагам вместо формы и продолжение с упавшего. С
 * копией - сервисы как на старом сервере, затем её данные.
 */
export function ServerSetupPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const q = useSearch({ strict: false }) as SetupSearch;
  const { backup, migrate } = q;
  const wipe = wipeOf(q);
  const source = `${backup ?? ''}|${migrate ?? ''}|${wipe ? 1 : 0}`;
  const qc = useQueryClient();
  const { data: s } = useServer(id);
  const cmds = useCommands();
  const plan = useQuery({
    queryKey: ['setup-plan', id, source],
    queryFn: () => {
      const p = new URLSearchParams();
      if (backup) p.set('backup', backup);
      if (migrate) p.set('migrate', migrate);
      if (wipe) p.set('wipe', '1');
      const qs = p.toString();
      return api<SetupPlan>(`/api/servers/${id}/setup${qs ? `?${qs}` : ''}`);
    },
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  // ход - отдельно от плана (план считается дольше) и не под ключом карточки сервера: его
  // перечитывают только события настройки, а не каждое событие сервера
  const prog = useQuery({
    queryKey: ['setup-progress', id],
    queryFn: () => api<{ progress: SetupProgress | null }>(`/api/servers/${id}/setup/progress`),
  });
  const [picking, setPicking] = useState(false);
  const [steps, setSteps] = useState<SetupStep[] | null>(null);
  const [planFor, setPlanFor] = useState<SetupPlan | null>(null);
  if (plan.data && plan.data !== planFor) {
    setPlanFor(plan.data);
    setSteps(plan.data.steps);
  }
  const [checks, setChecks] = useState<SetupCheck[] | null>(null);
  // другой источник (копия или пустой сервер) - шаги прежнего плана не показываем
  const [stepsKey, setStepsKey] = useState(source);
  if (source !== stepsKey) {
    setStepsKey(source);
    setSteps(null);
    setPlanFor(null);
    setChecks(null);
  }
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set());
  // служебные шаги свёрнуты строкой "включено N из M"
  const [systemOpen, setSystemOpen] = useState(false);
  // к форме из хода: поменять параметры после ошибки или настроить заново
  const [editing, setEditing] = useState(false);
  // настройка закончилась при открытой странице: её итог показываем и после успеха
  const [doneHere, setDoneHere] = useState(false);
  const act = useAction();
  const progress = prog.data?.progress ?? null;
  const running = Boolean(progress && !progress.finishedAt);
  const failedStep = progress?.finishedAt
    ? progress.steps.find((x) => x.state === 'failed')
    : undefined;
  // выбран другой источник - продолжать нечего: прошлый запуск был не с ним
  const resumeStep = progress && sameSource(q, progress) ? failedStep : undefined;
  // открыли без источника, а прошлый запуск с копией или переносом упал - показать его источник;
  // один раз: дальше выбор за владельцем
  const navigate = useNavigate();
  const sourceSeen = useRef(false);
  useEffect(() => {
    if (!prog.data || sourceSeen.current) return;
    sourceSeen.current = true;
    if (backup || migrate || !failedStep || !(progress?.backupId || progress?.migrateFrom)) return;
    void navigate({
      to: '/servers/$id/setup',
      params: { id },
      search: {
        backup: progress.backupId,
        migrate: progress.migrateFrom,
        wipe: progress.wipe ? '1' : '0',
      },
      replace: true,
    });
  }, [prog.data, backup, migrate, failedStep, progress, navigate, id]);
  // настройка закончилась - план заново: на сервере теперь другое, лишнее выключится
  const doneAt = progress?.finishedAt ?? null;
  const progLoaded = Boolean(prog.data);
  const seenDone = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!progLoaded) return;
    if (seenDone.current !== undefined && doneAt && doneAt !== seenDone.current) {
      void qc.invalidateQueries({ queryKey: ['setup-plan', id] });
      setDoneHere(true);
    }
    seenDone.current = doneAt;
  }, [doneAt, progLoaded, qc, id]);
  const progressAction = progress?.actionId;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reload = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      void qc.invalidateQueries({ queryKey: ['setup-progress', id] });
    };
    const un = subscribe((ev) => {
      if (ev.type === 'hello') return reload();
      if (ev.serverId !== id) return;
      // настройка началась, записала ход (server.changed) или закончилась - сразу
      if (ev.type === 'action.started' && ev.kind === 'server.setup') return reload();
      if (ev.type === 'server.changed' && running) return reload();
      if (!progressAction || ev.actionId !== progressAction) return;
      if (ev.type === 'action.finished') return reload();
      // вывод идёт: ход мог смениться, но не чаще раза в 2 с
      if (ev.type === 'action.stream') timer ??= setTimeout(reload, 2000);
    });
    return () => {
      un();
      if (timer) clearTimeout(timer);
    };
  }, [qc, id, progressAction, running]);
  const online = s?.status === 'online';
  const lock = s ? serverLock(s) : { busy: true, reason: undefined };
  const busy = picking || !online || lock.busy || act.busy || running || !steps || prog.isFetching;
  // ход вместо формы: пока идёт, после ошибки и после конца на этой странице
  const showProgress =
    Boolean(progress) &&
    (running || (!editing && (Boolean(resumeStep) || (doneHere && !failedStep))));

  const set = (stepId: string, patch: Partial<SetupStep> | ((st: SetupStep) => SetupStep)) =>
    setSteps((list) =>
      (list ?? []).map((st) =>
        st.id === stepId ? (typeof patch === 'function' ? patch(st) : { ...st, ...patch }) : st,
      ),
    );
  const body = (from?: string) => ({
    ...(backup ? { backupId: backup } : {}),
    ...(migrate ? { migrateFrom: migrate } : {}),
    ...(wipe ? { wipe: true } : {}),
    ...(from ? { from } : {}),
    steps: (steps ?? []).map((st) => ({
      id: st.id,
      enabled: st.enabled,
      answers: st.answers ?? {},
    })),
  });

  function start(from?: string) {
    void act.run(async () => {
      setChecks(null);
      if (!from) {
        const r = await api<{ checks: SetupCheck[]; canRun: boolean }>(
          `/api/servers/${id}/setup/preflight`,
          { method: 'POST', json: body() },
        );
        setChecks(r.checks);
        if (!r.canRun) return;
      }
      await api(`/api/servers/${id}/setup/run`, { method: 'POST', json: body(from) });
      setEditing(false);
      setDoneHere(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['servers', id], exact: true }),
        qc.invalidateQueries({ queryKey: ['setup-progress', id] }),
      ]);
    });
  }

  // шаг в свёрнутой группе - сначала раскрыть, затем прокрутить
  const openStep = (stepId: string) => {
    const st = steps?.find((x) => x.id === stepId);
    if (st && GROUP_OF[st.kind] === 'system' && !systemOpen) {
      setSystemOpen(true);
      requestAnimationFrame(() => scrollToStep(stepId));
    } else scrollToStep(stepId);
  };

  // шаги с непройденными проверками - по порядку на странице, ссылками к ним
  const failedSteps = (steps ?? []).filter((st) =>
    checks?.some((c) => c.step === st.id && c.level === 'fail'),
  );
  const noPasswords = (steps ?? []).filter((st) => {
    if (!st.enabled || st.kind !== 'service' || st.fromBackup || st.id.startsWith('awg-extra'))
      return false;
    if (st.modes && st.answers?.MODE !== 'reinstall') return false;
    const c = cmds.data?.find((x) => x.id === st.command);
    return secretsMissing(c?.params ?? [], st.answers ?? {});
  });
  const missingPasswords = noPasswords.length > 0;
  const enabled = (steps ?? []).filter((x) => x.enabled);
  const services = enabled.filter((x) => x.kind === 'service').length;

  /** Строка шага: название и пояснение, справа - включение или выбор для уже стоящего. */
  function stepRow(st: SetupStep) {
    const retire = st.kind === 'retire';
    const mode = (st.answers?.MODE ?? st.modes?.[0]) as SetupMode | undefined;
    const modeSelect = st.modes && (
      <Select
        size="sm"
        aria-label={st.title}
        value={mode}
        disabled={busy}
        className={retire ? 'w-full sm:max-w-sm' : 'w-44 shrink-0'}
        onChange={(e) => {
          const m = e.target.value as SetupMode;
          set(st.id, (x) => ({
            ...x,
            enabled: m !== 'skip',
            answers: { ...(x.answers ?? {}), MODE: m },
          }));
        }}
      >
        {st.modes.map((m) => (
          <option key={m} value={m}>
            {(retire ? RETIRE_LABEL[m] : undefined) ?? MODE_LABEL[m]}
          </option>
        ))}
      </Select>
    );
    const stepChecks = checks?.filter((c) => c.step === st.id) ?? [];
    const withFields =
      st.enabled &&
      ['service', 'inbounds', 'client-host', 'ssh-port'].includes(st.kind) &&
      !st.id.startsWith('awg-remove:') &&
      (!st.modes || st.answers?.MODE === 'reinstall');
    return (
      <div key={st.id} id={`step-${st.id}`} className="flex scroll-mt-20 flex-col gap-3 px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 grow">
            <div className={st.enabled ? 'text-sm font-medium' : 'text-sm font-medium text-muted'}>
              {st.title}
            </div>
            {st.note && <div className="text-xs text-muted">{st.note}</div>}
          </div>
          {st.modes ? (
            !retire && modeSelect
          ) : (
            <Switch
              label={st.title}
              checked={st.enabled}
              disabled={busy || Boolean(st.locked)}
              onChange={() => set(st.id, { enabled: !st.enabled })}
            />
          )}
        </div>
        {retire && modeSelect}
        {withFields && (
          <StepFields
            onBusy={setPicking}
            serverId={id}
            canPickPort={Boolean(s?.services.some((x) => x.kind === 'xui'))}
            step={st}
            cmd={cmds.data?.find((c) => c.id === st.command)}
            disabled={busy}
            expanded={expandedSteps.has(st.id)}
            toggle={() =>
              setExpandedSteps((o) => {
                const n = new Set(o);
                if (n.has(st.id)) n.delete(st.id);
                else n.add(st.id);
                return n;
              })
            }
            set={(name, value) =>
              set(st.id, (x) => ({
                ...x,
                answers: { ...(x.answers ?? {}), [name]: value },
              }))
            }
          />
        )}
        {stepChecks.map((c, i) => (
          <div
            key={`${c.text}-${i}`}
            className={c.level === 'fail' ? 'text-xs text-bad' : 'text-xs text-warn'}
          >
            {c.text}
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      <Breadcrumbs
        items={[
          { label: 'Серверы', to: '/' },
          { label: s?.name ?? '', to: `/servers/${id}` },
          { label: 'Настройка сервера' },
        ]}
      />
      <div className="flex flex-wrap items-center gap-3">
        <PageTitle hero>Настройка сервера</PageTitle>
        <div className="grow" />
        <ButtonLink
          to="/servers/$id"
          params={{ id }}
          size="sm"
          label="Сервер"
          title="Карточка сервера"
        >
          <Server className="size-3.5" />
        </ButtonLink>
      </div>
      {!online && s && <Alert tone="bad">Сервер не в сети</Alert>}
      {plan.error && <Alert tone="bad">{plan.error.message}</Alert>}
      {act.error && <Alert tone="bad">{act.error}</Alert>}

      {showProgress && progress ? (
        <ProgressCard
          serverId={id}
          progress={progress}
          disabled={busy || missingPasswords}
          title={missingPasswords ? 'Не заполнены пароли' : lock.reason}
          onContinue={start}
          onEdit={() => setEditing(true)}
        />
      ) : (
        <>
          <SourceCard
            serverId={id}
            q={q}
            installed={plan.data?.installed}
            disabled={!online || lock.busy || running || act.busy}
          />
          {!steps ? (
            <Card className="p-8 text-[13px] text-muted">
              Опрос сервера: что уже сделано, а что нужно&hellip;
            </Card>
          ) : (
            GROUPS.map((g) => {
              const list = steps.filter((st) => GROUP_OF[st.kind] === g.id);
              if (list.length === 0) return null;
              const on = list.filter((x) => x.enabled).length;
              const folded = g.id === 'system' && !systemOpen;
              return (
                <Section
                  key={g.id}
                  title={g.title}
                  info={g.info}
                  extra={
                    <span className="text-xs text-muted">
                      включено {on} из {list.length}
                    </span>
                  }
                  actions={
                    g.id === 'system' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSystemOpen((x) => !x)}
                        label={systemOpen ? 'Свернуть' : 'Показать'}
                        short={systemOpen ? 'Свернуть' : 'Показать'}
                      >
                        <ChevronDown className={systemOpen ? 'size-3.5 rotate-180' : 'size-3.5'} />
                      </Button>
                    )
                  }
                >
                  {!folded && (
                    <div className="flex flex-col divide-y divide-border">{list.map(stepRow)}</div>
                  )}
                </Section>
              );
            })
          )}

          {/* запуск - всегда на экране: что будет сделано или чего не хватает; отступ от нижней
              полосы телефона уже в паддинге блока прокрутки */}
          <div className="sticky bottom-0 z-10">
            <Card className="glass flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 shadow-lg">
              {/* сказать нечего (шаги ещё не получены) - блока нет: пустая строка давала отступ
                  над кнопкой */}
              {(failedSteps.length > 0 || missingPasswords || resumeStep || steps) && (
                <div className="flex min-w-0 grow basis-60 flex-col gap-0.5 text-[13px]">
                  {failedSteps.length > 0 && (
                    <div className="text-bad">
                      Не пройдены проверки: <StepLinks steps={failedSteps} onOpen={openStep} />
                    </div>
                  )}
                  {missingPasswords && (
                    <div className="text-bad">
                      Не заполнены пароли: <StepLinks steps={noPasswords} onOpen={openStep} />
                    </div>
                  )}
                  {resumeStep && (
                    <div className="text-muted">
                      Прошлая настройка остановилась на шаге &laquo;{resumeStep.title}&raquo;{' '}
                      <button
                        type="button"
                        className="text-accent underline-offset-2 hover:underline"
                        onClick={() => setEditing(false)}
                      >
                        ход настройки
                      </button>
                    </div>
                  )}
                  {failedSteps.length === 0 && !missingPasswords && steps && (
                    <div className="text-muted">
                      {enabled.length === 0
                        ? 'Ничего не выбрано'
                        : `${services} ${plural(services, 'сервис', 'сервиса', 'сервисов')}, всего ${enabled.length} ${plural(enabled.length, 'шаг', 'шага', 'шагов')}`}
                    </div>
                  )}
                </div>
              )}
              {/* на телефоне кнопки - во всю ширину под текстом */}
              <div className="ml-auto flex gap-2 max-sm:w-full">
                <Button
                  className="max-sm:flex-1"
                  variant={resumeStep ? 'default' : 'primary'}
                  disabled={busy || missingPasswords || enabled.length === 0}
                  title={lock.reason}
                  onClick={() => start()}
                >
                  <Play className="size-4" />
                  {resumeStep ? 'С начала' : 'Настроить'}
                </Button>
                {resumeStep && (
                  <Button
                    className="max-sm:flex-1"
                    variant="primary"
                    disabled={busy || missingPasswords}
                    title={lock.reason ?? `Продолжить с шага \u00ab${resumeStep.title}\u00bb`}
                    onClick={() => start(resumeStep.id)}
                  >
                    <RotateCcw className="size-4" />
                    Продолжить
                  </Button>
                )}
              </div>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
