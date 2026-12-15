// The pharmacies of one owner, inside that owner's row of the owner list: the
// first few names, each opening its pharmacy, then "+N more" opening the
// owner's page, where every one of them is listed.
//
// 2026-12-15, founder: one owner with several pharmacies (Ultra) must read as
// ONE owner, not as one row per shop. A synchronous server component: the
// pharmacies come from the shop rows the page already read.
//
// CLAUDE.md rule 6: the count in "+N more" is a count, not money, so it stays
// in the text face (no font-mono).
//
// A closed pharmacy (`archived_at` set) keeps its place in the owner's list,
// after the open ones, with "(closed)" after its name.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import { OWNER_ROW_PHARMACY_LIMIT, previewList } from '../../lib/adminAccountsPresentation';
import { EMPTY_VALUE, formatCount, type OwnerPharmacy } from '../../lib/adminViews';

/** The id of "This owner's pharmacies" on the owner page: "+N more" opens it. */
export const OWNER_PHARMACIES_ID = 'pharmacies';

interface OwnerPharmacyListProps {
  accountId: string;
  /** Already in the owner's order: the open ones first, the main pharmacy leading them. */
  pharmacies: readonly OwnerPharmacy[];
  t: Translate;
}

/** A pharmacy's name, or a plain phrase when the row has none. */
export function pharmacyName(name: string, t: Translate): string {
  return name.trim() === '' ? t('Pharmacy without a name') : name;
}

/**
 * The owner, named by the main pharmacy (the owner's own name is not in the
 * rows the owner pages read): "Owner of Banani Pharmacy". A main pharmacy that
 * is not in the rows, or whose name is blank, still gives words that read
 * as a sentence. `primaryShopName` is EMPTY_VALUE when it is not in the rows.
 */
export function ownerTitle(primaryShopName: string, t: Translate): string {
  if (primaryShopName === EMPTY_VALUE) return t('Owner without a main pharmacy');
  if (primaryShopName.trim() === '') return t('Owner of a pharmacy without a name');
  return t('Owner of {pharmacy}', { pharmacy: primaryShopName });
}

/** A pharmacy's name on the owner pages, with "(closed)" after a closed one. */
export function ownerPharmacyLabel(
  pharmacy: Pick<OwnerPharmacy, 'name' | 'archivedAt'>,
  t: Translate,
): string {
  const name = pharmacyName(pharmacy.name, t);
  return pharmacy.archivedAt === null ? name : name + ' ' + t('(closed)');
}

export default function OwnerPharmacyList({ accountId, pharmacies, t }: OwnerPharmacyListProps) {
  if (pharmacies.length === 0) return <span className="text-midGray">{EMPTY_VALUE}</span>;

  const { shown, moreCount } = previewList(pharmacies, OWNER_ROW_PHARMACY_LIMIT);
  // 10rem, like a table's name column: without it the other columns took the
  // width and a name broke word by word (worse in Bengali). On a phone the
  // table scrolls sideways inside its card instead.
  return (
    <ul className="m-0 grid min-w-[10rem] list-none gap-1 p-0">
      {shown.map((pharmacy) => (
        <li key={pharmacy.id} className="min-w-0">
          <Link href={`/shops/${pharmacy.id}`} className="admin-link font-medium">
            {ownerPharmacyLabel(pharmacy, t)}
          </Link>
        </li>
      ))}
      {moreCount > 0 ? (
        <li>
          {/* The words say what is behind the link, so no separate label is needed. */}
          <Link href={`/accounts/${accountId}#${OWNER_PHARMACIES_ID}`} className="admin-link text-small">
            {moreCount === 1
              ? t('+1 more pharmacy')
              : t('+{count} more pharmacies', { count: formatCount(moreCount) })}
          </Link>
        </li>
      ) : null}
    </ul>
  );
}
