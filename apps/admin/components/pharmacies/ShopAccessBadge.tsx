// How a pharmacy's app is allowed to work (`shops.commercial_status`), as an
// icon and plain words. The colour comes from `statusTone`, so "read_only"
// looks the same here as on every other page.

import type { Translate } from '../../i18n/translate';
import { shopAccessKind } from '../../lib/adminPharmacyPresentation';
import { statusTone } from '../../lib/adminPresentation';
import StatusBadge from '../ui/StatusBadge';

interface ShopAccessBadgeProps {
  status: string;
  t: Translate;
}

export default function ShopAccessBadge({ status, t }: ShopAccessBadgeProps) {
  const kind = shopAccessKind(status);
  if (kind === 'working') return <StatusBadge label={t('Working normally')} tone={statusTone(status)} t={t} />;
  if (kind === 'limited') return <StatusBadge label={t('Limited: view only')} tone={statusTone(status)} t={t} />;
  return <StatusBadge status={status} t={t} />;
}
