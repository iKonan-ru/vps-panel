/** Человеческие названия действий для журнала. */
export const actionTitles: Record<string, string> = {
  'baseline.apply': 'Исправление проблем',
  'firewall.enable': 'Включение firewall',
  'firewall.disable': 'Выключение firewall',
  'portsync.run': 'Пересчёт port-sync',
  'portsync.config': 'Настройки port-sync',
  'firewall.rules': 'Правила firewall',
  'docker.start': 'Docker: запуск',
  'docker.stop': 'Docker: остановка',
  'docker.restart': 'Docker: перезапуск',
  'docker.remove': 'Docker: удаление',
  'system.reboot': 'Перезагрузка',
  'ssh.port': 'Смена порта SSH',
  'server.uninstall': 'Полная очистка сервера',
  'server.detach': 'Снятие связей перед очисткой',
  'system.upgrade': 'Обновление пакетов',
  'fail2ban.unban': 'fail2ban: снятие бана',
  'server.setup': 'Настройка сервера',
  'ssh.keys.add': 'Добавление SSH-ключей root',
  'panel.backup': 'Резервная копия панели',
  'bot.bind': 'Telegram: привязка аккаунта к боту',
  'bot.unbind': 'Telegram: отвязка аккаунта от бота',
  'bot.off': 'Telegram: управление через бота отключено',
  'gclients.sync': 'Синхронизация клиентов',
  'ssh.keys.remove': 'Удаление SSH-ключа root',
  'ssh.keys.comment': 'Комментарий SSH-ключа root',
  'agent.install': 'Установка агента',
  'backup.create': 'Создание резервной копии',
  'backup.restore': 'Восстановление из резервной копии',
  'cert.issue': 'Выпуск сертификата',
  'cert.renew': 'Продление сертификата',
  'cert.consumers': 'Применение сертификата',
  'cert.remove': 'Удаление сертификата',
  'agent.update': 'Обновление агента',
  terminal: 'Терминал',
  cleanup: 'Очистка диска',
  'xui:set': '3X-UI: настройки',
  'xui:restart': '3X-UI: перезапуск',
  'xui:restart-xray': '3X-UI: перезапуск Xray',
  'xui:start': '3X-UI: запуск',
  'xui:stop': '3X-UI: остановка',
  'xui:enable': '3X-UI: включение автозапуска',
  'xui:disable': '3X-UI: выключение автозапуска',
  'xui:update': '3X-UI: обновление',
  'xui:xray': '3X-UI: обновление Xray',
  'server:ip': 'Смена IP-адреса сервера',
  'server:pause': 'Приостановка сервера',
  'server:resume': 'Возобновление сервера',
  'xui:token': '3X-UI: API-токен',
  'xui:inbound': '3X-UI: изменение inbound',
  'xui:inbound.add': '3X-UI: новые соединения VLESS',
  'xui:inbound.remove': '3X-UI: удаление inbound',
  'cascade:add': 'Каскад: добавление',
  'cascade:edit': 'Каскад: изменение',
  'cascade:remove': 'Каскад: удаление',
  'cascade:sync': 'Каскад: сверка шаблона Xray',
  'cascade:release': 'Каскад: служебные пользователи выхода',
  'xray:accesslog': 'Xray: журнал доступа',
  'awg:client.add': 'AWG: новый пользователь',
  'wdtt:password.add': 'WDTT: новый пароль',
  'wdtt:password.update': 'WDTT: изменение пароля',
  'wdtt:password.activate': 'WDTT: включение пароля',
  'wdtt:password.deactivate': 'WDTT: выключение пароля',
  'wdtt:password.delete': 'WDTT: удаление пароля',
  'wdtt:password.unbind-device': 'WDTT: отвязка устройства',
  'awg:client.remove': 'AWG: удаление пользователя',
  'awg:client.disable': 'AWG: выключение пользователя',
  'awg:client.enable': 'AWG: включение пользователя',
  'awg:client.rename': 'AWG: переименование пользователя',
  'awg:instance.setparams': 'AWG: смена версии и параметров',
  'awg:traceroute': 'AWG: скрытие узла в трассировке',
  // панель их не запускает, названия - для записей журнала
  'awg:import': 'AWG: перенос ключей пользователей AWP в панель',
  'awg:table.stripkeys': 'AWG: удаление ключей пользователей AWP с сервера',
  'awp:key.remove': 'Снятие ключа Amnezia Web Panel',
  'mtproxyl:update': 'MTProxyL: обновление',
  'mtproxyl:restart': 'MTProxyL: перезапуск',
  'mtproxyl:port.set': 'MTProxyL: порт',
  'mtproxyl:settings.set': 'MTProxyL: настройка',
  'mtproxyl:panel.update': 'MTProxyL: обновление панели',
  'mtproxyl:panel.restart': 'MTProxyL: перезапуск панели',
  'mtproxyl:engine.versions': 'MTProxyL: версии движка',
  'mtproxyl:engine.update': 'MTProxyL: обновление движка',
  'mtproxyl:host': 'MTProxyL: адрес в ссылках',
  'wdtt:update': 'WDTT: обновление',
  'naive:update': 'Прокси для браузера: обновление',
  // не действие: перепроверка состояния сервера после действия (кнопки недоступны)
  'status.refresh': 'Проверка состояния сервера',
};

/**
 * Действия, которые не занимают сервер: терминал и чтения (ссылка и версии движка MTProxyL,
 * токен 3X-UI).
 */
const NON_BLOCKING = new Set([
  'terminal',
  'mtproxyl:secret.link',
  'mtproxyl:engine.versions',
  'xui:token',
]);

/**
 * Занимает ли действие сервер: пока идёт такое действие, другие изменения на этом сервере
 * не запускаются (кнопки неактивны, панель отвечает 409).
 */
export function isBlockingAction(kind: string): boolean {
  return !NON_BLOCKING.has(kind);
}

/** Действия-обновления сервисов: по их окончании панель перепроверяет версии сама. */
export const SERVICE_UPDATE_ACTIONS: ReadonlySet<string> = new Set([
  'xui:update',
  'xui:xray',
  'mtproxyl:update',
  'mtproxyl:panel.update',
  'wdtt:update',
  'naive:update',
]);

/** Строка журнала действий в списках (без вывода: он - в /api/actions/:id). */
export interface ActionListRow {
  id: string;
  serverId: string | null;
  kind: string;
  params: Record<string, unknown>;
  startedAt: string;
  finishedAt: string | null;
  exitCode: number | null;
  /** admin - из интерфейса, telegram - из бота */
  initiator: string;
}

/** Название действия для человека; у команд каталога - её заголовок из параметров. */
export function actionTitle(kind: string, params?: Record<string, unknown>): string {
  if (kind.startsWith('command:') && typeof params?.title === 'string')
    return `команда \u00ab${params.title}\u00bb`;
  return actionTitles[kind] ?? kind.replace('command:', 'Команда ');
}
