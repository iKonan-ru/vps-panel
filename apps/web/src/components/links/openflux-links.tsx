import { LinkButton } from '@/components/ui/link-button';
import { QrCode } from '@/components/ui/qr-code';
import { Tabs } from '@/components/ui/tabs';
import { useState } from 'react';

/** OpenFlux в карточке клиента: подписка устройства (у iPhone её нет) и ссылка этого сервера. */
export function OpenfluxLinksView({ link, sub }: { link: string; sub?: string | undefined }) {
  const [kind, setKind] = useState<'sub' | 'link'>('sub');
  const isSub = kind === 'sub' && !!sub;
  const href = isSub ? sub : link;
  return (
    <div className="flex flex-col gap-3">
      {sub && (
        <Tabs
          items={[
            { id: 'sub', title: 'Подписка' },
            { id: 'link', title: 'Ссылка сервера' },
          ]}
          value={kind}
          onChange={setKind}
        />
      )}
      <div className="text-[13px] text-muted">
        {isSub
          ? 'Все серверы этого устройства, обновляются сами. Нужен OpenFlux 3.7 или новее.'
          : 'Ссылка содержит ключ канала; канал рассчитан на одно устройство'}
      </div>
      <QrCode
        text={href}
        alt={isSub ? 'QR-код подписки OpenFlux' : 'QR-код ссылки OpenFlux'}
        level="L"
      />
      <LinkButton
        href={href}
        variant="primary"
        size="md"
        wide
        copyTitle={isSub ? 'Скопировать подписку' : 'Скопировать ссылку'}
      >
        {isSub ? 'Добавить подписку' : 'Открыть в OpenFlux'}
      </LinkButton>
    </div>
  );
}
