// The /pharmacies directory: one row per pharmacy, name first.
//
// A synchronous server component: the page hands it the rows it already read,
// its own clock reading and its translator. Nothing here reads data.
//
// The whole row opens the pharmacy: the name link is stretched over the row
// (`after:inset-0`), so a click anywhere on it lands on /shops/<id>, while the
// link itself stays the one focusable, announced control.
//
// 2026-12-15, founder: a pharmacy is shown with its OWNER. The Owner column
// links to /accounts/<id>, where all of that owner's pharmacies are together.
// That link sits above the stretched one (`relative z-[1]`), so it opens the
// owner and not the pharmacy. A pharmacy not linked to an owner account yet
// shows a dash. The column is drawn only for a reader who may open /accounts.
// Every row shows the same "See owner", so a screen reader hears whose owner
// instead ("See owner of <pharmacy>"); the words on screen do not change.
//
// A pharmacy whose name is blank reads "Pharmacy without a name", never an
// empty link. In Bengali on a wide screen the eight columns must fit the card
// without a sideways scroll: the rows are marked `admin-dense-bn` and the
// owner link and the longest header `admin-wrap-bn` (app/globals.css says
// what each does); English and phones are unchanged.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import { pharmacyName } from '../accounts/OwnerPharmacyList';
import { otherName, placeLine } from '../../lib/adminPharmacyPresentation';
import type { ShopListRow } from '../../lib/adminPlatformQueries';
import { formatHumanDate, formatHumanDateTime, formatRelativeTime } from '../../lib/adminPresentation';
import { EMPTY_VALUE } from '../../lib/adminViews';
import { formatPhone } from '../../lib/platformStats';
import Icon from '../ui/Icon';
import PlanBadge from '../ui/PlanBadge';
import { TableShell } from '../ui/Table';
import ShopAccessBadge from './ShopAccessBadge';

interface PharmacyListTableProps {
  rows: readonly ShopListRow[];
  /** The page's single clock reading, for "2 hr ago". */
  nowMs: number;
  /** Whether the reader may open /accounts/<id> (accounts.read). */
  mayOpenOwner: boolean;
  t: Translate;
}

function OwnerCell({ accountId, pharmacy, t }: { accountId: string | null; pharmacy: string; t: Translate }) {
  if (accountId === null) return <span className="text-midGray">{EMPTY_VALUE}</span>;
  return (
    <Link href={'/accounts/' + accountId} className="admin-link relative z-[1] text-small">
      <Icon name="users" size={16} />
      <span aria-hidden="true">{t('See owner')}</span>
      <span className="sr-only">{t('See owner of {pharmacy}', { pharmacy })}</span>
    </Link>
  );
}

export default function PharmacyListTable({ rows, nowMs, mayOpenOwner, t }: PharmacyListTableProps) {
  const now = new Date(nowMs);

  return (
    <TableShell label={t('Pharmacy list')}>
      <thead>
        <tr className="admin-dense-bn">
          <th scope="col">{t('Pharmacy')}</th>
          {mayOpenOwner ? <th scope="col">{t('Owner')}</th> : null}
          <th scope="col">{t('Phone')}</th>
          <th scope="col">{t('Plan')}</th>
          <th scope="col">{t('Shop access')}</th>
          <th scope="col">{t('Joined')}</th>
          <th scope="col" className="admin-wrap-bn">{t('Last update received')}</th>
          <th scope="col" className="admin-row-arrow">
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
            <tr key={shop.id} className="admin-dense-bn relative">
              <th scope="row">
                <Link
                  href={'/shops/' + shop.id}
                  className="admin-cell-primary after:absolute after:inset-0 after:content-['']"
                >
                  {pharmacyName(shop.name, t)}
                </Link>
                {sub.length > 0 ? <span className="admin-cell-sub">{sub}</span> : null}
              </th>
              {mayOpenOwner ? (
                <td className="admin-nowrap admin-wrap-bn">
                  <OwnerCell accountId={shop.billingAccountId} pharmacy={pharmacyName(shop.name, t)} t={t} />
                </td>
              ) : null}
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
              <td className="admin-num admin-row-arrow">
                <Icon name="chevron-right" size={18} className="text-midGray" />
              </td>
            </tr>
          );
        })}
      </tbody>
    </TableShell>
  );
}
