import { ClientWatchSettings } from '@/components/client-watch';
import { FirefoxSettings } from '@/components/firefox-settings';
import { LogsSettings } from '@/components/logs-settings';
import { OpenfluxDocsSettings } from '@/components/openflux-docs-settings';
import { PanelBackupSettings } from '@/components/panel-backup-settings';
import { PANEL_VERSION_ANCHOR } from '@/components/panel-version-badge';
import { PanelVersionSettings } from '@/components/panel-version-settings';
import { ReachSettings } from '@/components/reach-settings';
import { TagsSettings } from '@/components/tags-settings';
import { TelegramSettings } from '@/components/telegram-settings';
import { PageTitle } from '@/components/ui/page-title';
import { Tabs } from '@/components/ui/tabs';
import { WdttSettings } from '@/components/wdtt-settings';
import { useNavigate, useParams } from '@tanstack/react-router';

/** Вкладки настроек: id - в адресе (/settings/<id>), без вкладки - первая. */
export const SETTINGS_TABS = [
  { id: 'panel', title: 'Панель' },
  { id: 'notify', title: 'Уведомления' },
  { id: 'servers', title: 'Серверы' },
  { id: 'services', title: 'Сервисы' },
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]['id'];

/** Настройки панели по вкладкам; аккаунт - отдельная страница (меню пользователя). */
export function SettingsPage() {
  const params = useParams({ strict: false }) as { tab?: string };
  const navigate = useNavigate();
  const tab: SettingsTab = SETTINGS_TABS.find((t) => t.id === params.tab)?.id ?? 'panel';
  return (
    <>
      <PageTitle>Настройки</PageTitle>
      <Tabs
        items={SETTINGS_TABS.map((t) => ({ id: t.id, title: t.title }))}
        value={tab}
        onChange={(t) => void navigate({ to: '/settings/$tab', params: { tab: t } })}
      />
      <div key={tab} className="flex animate-fade-in flex-col gap-5 [&>*]:shrink-0">
        {tab === 'panel' && (
          <>
            {/* якорь: сюда ведёт плашка версии у логотипа */}
            <div id={PANEL_VERSION_ANCHOR} className="scroll-mt-4">
              <PanelVersionSettings />
            </div>
            <PanelBackupSettings />
          </>
        )}
        {tab === 'notify' && (
          <>
            <TelegramSettings />
            <ClientWatchSettings />
          </>
        )}
        {tab === 'servers' && (
          <>
            <ReachSettings />
            <LogsSettings />
            <TagsSettings />
          </>
        )}
        {tab === 'services' && (
          <>
            <WdttSettings />
            <OpenfluxDocsSettings />
            <FirefoxSettings />
          </>
        )}
      </div>
    </>
  );
}
