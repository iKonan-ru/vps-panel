import { LinkButton } from '@/components/ui/link-button';
import { useApps } from '@/lib/apps';
import { Link } from '@tanstack/react-router';
import type { AppLink, AppOs } from '@vps/protocol';

/** Ссылка на файл или магазин: переход и копирование, чтобы переслать клиенту. */
export function AppLinkButton({ link, wide }: { link: AppLink; wide?: boolean }) {
  const title = [link.version, link.note].filter(Boolean).join(', ');
  return (
    <LinkButton
      href={link.url}
      wide={Boolean(wide)}
      title={title || link.url}
      copyTitle={`Скопировать ссылку: ${link.label}`}
    >
      {link.label}
      {link.version && <span className="truncate font-normal text-muted">{link.version}</span>}
    </LinkButton>
  );
}

/** Где скачать приложение под устройство клиента; ОС неизвестна - ссылка на "Приложения". */
export function AppLinks({ appId, os }: { appId: string; os: AppOs | null | undefined }) {
  const { data } = useApps();
  const app = data?.apps.find((a) => a.id === appId);
  if (!app) return null;
  const platform = os ? app.platforms.find((p) => p.os === os) : undefined;
  if (!platform)
    return (
      <div className="text-xs text-muted">
        Приложение {app.name} для любой ОС&nbsp;&mdash; на странице{' '}
        <Link to="/apps" className="text-accent hover:underline">
          &laquo;Приложения&raquo;
        </Link>
      </div>
    );
  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="text-xs text-muted">
        {app.name} для {platform.title}:
      </div>
      <div className="flex flex-wrap gap-2">
        {platform.links.map((l) => (
          <AppLinkButton key={l.url} link={l} />
        ))}
      </div>
    </div>
  );
}
