// The /pharmacies directory: one row per pharmacy, name first.
//
// A synchronous server component: the page hands it the rows it already read,
// its own clock reading and its translator. Nothing here reads data.
//
// The whole row opens the pharmacy: the name link is stretched over the row
// (`after:inset-0`), so a click anywhere on it lands on /shops/<id>, while the
// link itself stays the one focusable, announced control.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import { otherName, placeLine } from '../../lib/adminPharmacyPresentation';
import type { ShopListRow } from '../../lib/adminPlatformQueries';
import { formatHumanDate, formatHumanDateTime, formatRelativeTime } from '../../lib/adminPresentation';
import { formatPhone } from '../../lib/platformStats';
import Icon from '../ui/Icon';
import PlanBadge from '../ui/PlanBadge';
import { TableShell } from '../ui/Table';
import ShopAccessBadge from './ShopAccessBadge';

interface PharmacyListTableProps {
  rows: readonly ShopListRow[];
  /** The page's single clock reading, for "2 hr ago". */
  nowMs: number;
  t: Translate;
}

export default function PharmacyListTable({ rows, nowMs, t }: PharmacyListTableProps) {
  const now = new Date(nowMs);

  return (
    <TableShell label={t('Pharmacy list')}>
      <thead>
        <tr>
          <th scope="col">{t('Pharmacy')}</th>
          <th scope="col">{t('Phone')}</th>
          <th scope="col">{t('Plan')}</th>
          <th scope="col">{t('Shop access')}</th>
          <th scope="col">{t('Joined')}</th>
          <th scope="col">{t('Last update received')}</th>
          <th scope="col">
            <span className="sr-only">{t('Open pharmacy')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((shop) => {
          const second = otherName(shop.name, shop.nameEn);
          const place = placeLine(shop.thana, shop.district);
          const sub = [second, place].filter((part) => part !== null).join(' · ');
          return (
            <tr key={shop.id} className="relative">
              <th scope="row">
                <Link
                  href={'/shops/' + shop.id}
                  className="admin-cell-primary after:absolute after:inset-0 after:content-['']"
                >
                  {shop.name}
                </Link>
                {sub.length > 0 ? <span className="admin-cell-sub">{sub}</span> : null}
              </th>
              <td className="admin-nowrap font-sans tabular-nums">{formatPhone(shop.phone)}</td>
              <td>
                {shop.plan.trim() === '' ? '—' : <PlanBadge tier={shop.plan.trim()} t={t} />}
              </td>
              <td>
                <ShopAccessBadge status={shop.commercialStatus} t={t} />
              </td>
              <td className="admin-nowrap">{formatHumanDate(shop.createdAt, t)}</td>
              {/* The last change that SYNCED from the phone, not the last time
                  somebody opened the app: the schema keeps the client's
                  timestamp. Never call it "last seen". */}
              <td className="admin-nowrap" title={formatHumanDateTime(shop.updatedAt, t)}>
                {formatRelativeTime(shop.updatedAt, now, t)}
              </td>
              <td className="admin-num">
                <Icon name="chevron-right" size={18} className="text-midGray" />
              </td>
            </tr>
          );
        })}
      </tbody>
    </TableShell>
  );
}
