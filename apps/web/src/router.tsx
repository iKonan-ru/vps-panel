import { APP_SCROLL_ID, AppLayout } from '@/components/layout';
import { Button } from '@/components/ui/button';
import { useMe, useSetupStatus } from '@/lib/auth';
import { LoginPage, NoAdminPage } from '@/pages/login';
import { ServersPage } from '@/pages/servers';
import {
  Navigate,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from '@tanstack/react-router';

// страницы, кроме входа и списка серверов, грузятся по первому заходу: телефон не качает всю
// сборку (xterm, QR, все страницы) до первого экрана

const AppsPage = lazyRouteComponent(() => import('@/pages/apps'), 'AppsPage');
const ClientPage = lazyRouteComponent(() => import('@/pages/client'), 'ClientPage');
const ClientServerPage = lazyRouteComponent(
  () => import('@/pages/client-server'),
  'ClientServerPage',
);
const ClientsPage = lazyRouteComponent(() => import('@/pages/clients'), 'ClientsPage');
const CommandRunPage = lazyRouteComponent(() => import('@/pages/command-run'), 'CommandRunPage');
const CommandsPage = lazyRouteComponent(() => import('@/pages/commands'), 'CommandsPage');
const OpenPanelPage = lazyRouteComponent(() => import('@/pages/open-panel'), 'OpenPanelPage');
const LogPage = lazyRouteComponent(() => import('@/pages/log'), 'LogPage');
const ServerPage = lazyRouteComponent(() => import('@/pages/server'), 'ServerPage');
const ServerNewPage = lazyRouteComponent(() => import('@/pages/server-new'), 'ServerNewPage');
const ServerSetupPage = lazyRouteComponent(() => import('@/pages/server-setup'), 'ServerSetupPage');
const ServicesPage = lazyRouteComponent(() => import('@/pages/services'), 'ServicesPage');
const SettingsPage = lazyRouteComponent(() => import('@/pages/settings'), 'SettingsPage');
const AccountPage = lazyRouteComponent(() => import('@/pages/account'), 'AccountPage');

function Root() {
  return <Outlet />;
}

/** Корень: без администратора или сессии - страница входа, иначе приложение. */
function Gate() {
  const setup = useSetupStatus();
  const me = useMe();
  if (setup.isLoading || me.isLoading)
    return <div className="p-8 text-muted">Загрузка&hellip;</div>;
  // панель не ответила (502 во время выкладки) - это не "не вошёл": на вход не уводим
  if (me.error)
    return (
      <div className="flex flex-col items-start gap-3 p-8">
        <div className="text-bad">Панель не отвечает: {me.error.message}</div>
        <Button size="sm" onClick={() => void me.refetch()}>
          Повторить
        </Button>
      </div>
    );
  if (!me.data || (setup.data && !setup.data.setupDone)) {
    // пришли по ссылке (уведомление в Telegram) без сессии: после входа - на ту же страницу
    const back = location.pathname + location.search;
    return <Navigate to="/login" search={back === '/' ? {} : { next: back }} />;
  }
  return <AppLayout login={me.data.login} name={me.data.displayName || me.data.login} />;
}

const rootRoute = createRootRoute({ component: Root });
/** Одна страница входа: без администратора - как его создать из консоли. */
function Entry() {
  const setup = useSetupStatus();
  const me = useMe();
  if (setup.isLoading || me.isLoading)
    return <div className="p-8 text-muted">Загрузка&hellip;</div>;
  if (me.data) return <Navigate to="/" />;
  if (setup.data && !setup.data.setupDone) return <NoAdminPage />;
  return <LoginPage />;
}

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  // next - куда вернуться после входа (страница панели или панель сервиса на поддомене)
  validateSearch: (s: Record<string, unknown>): { next?: string } =>
    typeof s.next === 'string' ? { next: s.next } : {},
  component: Entry,
});
/**
 * "Открываю панель" сервиса: проверка канала до панели на сервере перед переходом на поддомен.
 * Без каркаса (открывается в новой вкладке); без сессии сама уводит на вход с возвратом.
 */
const openPanelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/open/$label',
  component: OpenPanelPage,
});
const appRoute = createRoute({ getParentRoute: () => rootRoute, id: 'app', component: Gate });
const serversRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  // tag - фильтр списка по тегу (в адресе: переживает обновление страницы и "назад")
  validateSearch: (s: Record<string, unknown>): { tag?: string } =>
    typeof s.tag === 'string' && s.tag ? { tag: s.tag } : {},
  component: ServersPage,
});
const newServerRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/servers/new',
  component: ServerNewPage,
});
const serverRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/servers/$id',
  component: ServerPage,
});
/**
 * Настройка сервера в один клик; backup - копия, migrate - перенос с этого сервера, wipe -
 * очистка ("1"/"0", без него - по умолчанию).
 */
const serverSetupRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/servers/$id/setup',
  validateSearch: (raw: Record<string, unknown>) => ({
    backup: typeof raw.backup === 'string' ? raw.backup : undefined,
    migrate: typeof raw.migrate === 'string' ? raw.migrate : undefined,
    wipe:
      raw.wipe === '1' || raw.wipe === 1
        ? '1'
        : raw.wipe === '0' || raw.wipe === 0
          ? '0'
          : undefined,
  }),
  component: ServerSetupPage,
});
/** Вкладка карточки в адресе: /servers/<id>/firewall, /servers/<id>/docker и т.д. */
const serverTabRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/servers/$id/$tab',
  component: ServerPage,
});
const commandsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/commands',
  // server - пришли из карточки сервера: форма команды откроется сразу с ним
  validateSearch: (raw: Record<string, unknown>) => ({
    server: typeof raw.server === 'string' ? raw.server : undefined,
  }),
  component: CommandsPage,
});
const commandRunRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/commands/$id',
  validateSearch: (raw: Record<string, unknown>) => {
    // preset - ответы формы из ссылки (удаление экземпляра AWG), только строки; что применить,
    // решает форма (поля команды, без паролей и подтверждения)
    const p = raw.preset;
    const preset =
      p && typeof p === 'object' && !Array.isArray(p)
        ? Object.fromEntries(
            Object.entries(p as Record<string, unknown>).filter(
              (e): e is [string, string] => typeof e[1] === 'string',
            ),
          )
        : undefined;
    return {
      server: typeof raw.server === 'string' ? raw.server : undefined,
      run: typeof raw.run === 'string' ? raw.run : undefined,
      tab:
        raw.tab === 'form' || raw.tab === 'output' || raw.tab === 'history'
          ? (raw.tab as 'form' | 'output' | 'history')
          : undefined,
      ...(preset ? { preset } : {}),
    };
  },
  component: CommandRunPage,
});
const logRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/log',
  component: LogPage,
});
const clientsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/clients',
  component: ClientsPage,
});
const clientRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/clients/$id',
  component: ClientPage,
});
/** Клиент на одном сервере: живая статистика по сервисам. */
const clientServerRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/clients/$id/servers/$serverId',
  component: ClientServerPage,
});
const servicesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/services',
  component: ServicesPage,
});
const appsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/apps',
  component: AppsPage,
});
const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  component: SettingsPage,
});
/** Вкладка настроек в адресе: /settings/notify, /settings/servers и т.д. */
const settingsTabRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/$tab',
  component: SettingsPage,
});
const accountRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/account',
  component: AccountPage,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  openPanelRoute,
  appRoute.addChildren([
    serversRoute,
    newServerRoute,
    serverRoute,
    serverSetupRoute,
    serverTabRoute,
    commandsRoute,
    commandRunRoute,
    logRoute,
    servicesRoute,
    clientsRoute,
    clientRoute,
    clientServerRoute,
    appsRoute,
    settingsRoute,
    settingsTabRoute,
    accountRoute,
  ]),
]);

/**
 * Прокрутка: новый переход - страница сверху, "Назад" и "Вперёд" - туда, где был. Прокручивается
 * не окно, а блок страницы в каркасе (APP_SCROLL_ID), поэтому он указан явно.
 */
export const router = createRouter({
  routeTree,
  scrollRestoration: true,
  scrollToTopSelectors: ['window', `#${APP_SCROLL_ID}`],
  // наведение на ссылку - код страницы грузится заранее
  defaultPreload: 'intent',
});

/**
 * Код страниц - заранее, как только браузер свободен: первый переход (после открытия или
 * обновления страницы) идёт без ожидания загрузки, как следующие. Не загрузилось - загрузится при
 * переходе, как раньше.
 */
const PRELOAD = [
  ServerPage,
  ClientsPage,
  ClientPage,
  ServicesPage,
  SettingsPage,
  LogPage,
  CommandsPage,
  AppsPage,
  AccountPage,
];
function preloadPages() {
  for (const page of PRELOAD) page.preload?.()?.catch(() => undefined);
}
// requestIdleCallback нет в Safari - там через полторы секунды после загрузки
const idle = (window as Partial<Pick<Window, 'requestIdleCallback'>>).requestIdleCallback;
if (typeof idle === 'function') window.requestIdleCallback(preloadPages, { timeout: 3000 });
else setTimeout(preloadPages, 1500);

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
