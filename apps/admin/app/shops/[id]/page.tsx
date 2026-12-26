import Link from 'next/link';
import { notFound } from 'next/navigation';
import ErrorNotice from '../../../components/ErrorNotice';
import MedicineUploadCard, { MEDICINE_UPLOAD_ANCHOR } from '../../../components/pharmacies/MedicineUploadCard';
import ShopAccessBadge from '../../../components/pharmacies/ShopAccessBadge';
import ShopFigures from '../../../components/pharmacies/ShopFigures';
import ShopLocationCard from '../../../components/pharmacies/ShopLocationCard';
import ShopPeopleCard from '../../../components/pharmacies/ShopPeopleCard';
import ShopProfileCards from '../../../components/pharmacies/ShopProfileCards';
import ShopSupportCard from '../../../components/pharmacies/ShopSupportCard';
import Disclosure from '../../../components/ui/Disclosure';
import Icon from '../../../components/ui/Icon';
import KeyValueList from '../../../components/ui/KeyValueList';
import PageHero from '../../../components/ui/PageHero';
import PlanBadge from '../../../components/ui/PlanBadge';
import { requireAdminPermission } from '../../../lib/adminAuthz';
import {
  hasPlottableCoordinates,
  isPlottable,
  noLocationConsent,
  type ShopLocationRow,
} from '../../../lib/adminGeo';
import { getTranslator } from '../../../lib/adminLocale';
import {
  listShopSupportNotes,
  listSupportCaseSummaries,
  shopLocationFor,
  type ShopSupportNote,
} from '../../../lib/adminPlatformQueries';
import { formatHumanDate } from '../../../lib/adminPresentation';
import { getShopDetail } from '../../../lib/adminQueries';
import type { SupportCaseSummary } from '../../../lib/adminSupport';
import { isUuid, type ShopDetailView } from '../../../lib/adminViews';
import { readUploadContext, type UploadContext } from '../../../lib/medicineUploadStore';
import { formatPhone } from '../../../lib/platformStats';
import { toDisplayMessage } from '../../../lib/errors';

// Batch 3 §8.2 — the pharmacy drill-down.
//
// ONE SHOP'S ROWS, AND NEVER ANOTHER'S. Every read below is keyed by the same
// validated id, and the support block filters on `shop_id` in the query rather
// than in JavaScript — a client-side filter over a wider read is one missing
// `continue` away from showing a neighbour's case.
//
// THE LOCATION BLOCK IS GATED TWICE, AND BOTH GATES ARE REAL.
//   1. `maps.read`, because a coordinate is not inside `shops.read`'s scope;
//   2. §8.6's consent rule, which lib/adminGeo.ts owns. `noLocationConsent` is
//      the shipped consent source and it returns null for every shop, so
//      `isPlottable` is false for every shop and no coordinate is rendered
//      until gate E13 lands a real, versioned, revocable consent record.
//
// THE BLOCK IS STILL BUILT, and that is the point: enabling it later is a data
// and policy change rather than new code. What it renders today is whether a
// coordinate EXISTS and why it is withheld — never the coordinate.
//
// 2026-12-26: medicines from a sheet are added here, to the pharmacy the page
// is about (components/pharmacies/MedicineUploadCard.tsx). Whether it can take
// them is read only for a role with `medicines.upload`, and a failure of that
// read costs the card and not the page.
//
// 2026-12-14 redesign: the same reads, drawn as a profile — hero with the
// name and badges, four figures, then one card per idea. The cards live in
// components/pharmacies/ and only draw what this page hands them.

export const dynamic = 'force-dynamic';

interface ShopPageProps {
  params: Promise<{ id: string }>;
}

interface ShopBundle {
  detail: ShopDetailView;
  cases: readonly SupportCaseSummary[];
  /** The actual notes on those cases, newest first (Gate 5 finding 16). */
  notes: readonly ShopSupportNote[];
  casesFollowed: number;
  /** Round 14 finding 12: older notes exist inside a case this view followed. */
  olderNotesWithheld: boolean;
  location: ShopLocationRow | null;
}

type BundleResult =
  | { ok: true; bundle: ShopBundle | null; nowMs: number }
  | { ok: false; message: string };

/**
 * The three reads, in parallel, against one instant.
 *
 * The support read is issued without `support.read`, deliberately: a support
 * case is platform data ABOUT this shop, and §4.2 gives a `shops.read` holder
 * the drill-down in full. What `support.write` gates is CHANGING a case, which
 * happens on the Support page — this block is read-only and links there.
 */
async function loadShop(id: string, mayReadLocation: boolean): Promise<BundleResult> {
  try {
    const now = new Date();
    const [detail, cases, location] = await Promise.all([
      getShopDetail(id, now),
      listSupportCaseSummaries({ shopId: id }, now),
      // Not read at all without the permission. A figure nobody may see should
      // not be fetched either — the narrowest read is the one never issued.
      mayReadLocation ? shopLocationFor(id) : Promise.resolve(null),
    ]);
    if (detail === null) return { ok: true, bundle: null, nowMs: now.getTime() };
    // The notes come AFTER the cases, because a note is read per case id and
    // the case ids are what scope it to this shop. There is no path that reads
    // a note without a case that belongs here.
    const { notes, casesFollowed, olderNotesWithheld } = await listShopSupportNotes(cases);
    return {
      ok: true,
      bundle: { detail, cases, notes, casesFollowed, olderNotesWithheld, location },
      nowMs: now.getTime(),
    };
  } catch (error: unknown) {
    console.error('[admin] shop detail failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

/** Null when it could not be read: the card then says so, and the rest of the page stands. */
async function loadUploadContext(id: string): Promise<UploadContext | null> {
  try {
    return await readUploadContext(id, false);
  } catch (error: unknown) {
    console.error('[admin] medicine upload context failed to load:', error);
    return null;
  }
}

/** Ids and stored keys, for whoever has to look a pharmacy up in the database. */
function technicalRows(detail: ShopDetailView): { id: string; label: string; value: string }[] {
  const { shop } = detail;
  return [
    { id: 'shop-id', label: 'Shop', value: shop.id },
    { id: 'account-id', label: 'Billing account', value: detail.accountId ?? '—' },
    { id: 'plan-key', label: 'Plan (shops.plan / tier)', value: shop.plan + ' / ' + detail.tier },
    { id: 'status-key', label: 'Entitlement status', value: detail.entitlementStatus },
    { id: 'commercial', label: 'Commercial status', value: shop.commercialStatus },
    { id: 'reason', label: 'Commercial reason', value: shop.commercialReason ?? '—' },
    {
      id: 'members',
      label: 'Memberships',
      value: detail.memberships.length === 0
        ? '—'
        : detail.memberships.map((member) => member.id + ' (' + member.role + ')').join(', '),
    },
  ];
}

export default async function ShopDetailPage({ params }: ShopPageProps) {
  let permissions: readonly string[];
  try {
    const session = await requireAdminPermission('shops.read');
    permissions = session.permissions;
  } catch (error: unknown) {
    console.error('[admin] shop detail denied:', error);
    const { t } = await getTranslator();
    return (
      <>
        <PageHero eyebrow={t('Pharmacies')} title={t('Pharmacy')} />
        <div className="admin-stack">
          <ErrorNotice message={toDisplayMessage(error)} t={t} />
        </div>
      </>
    );
  }

  // Validated before it reaches a query: this parameter chooses which shop a
  // service-role read returns.
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const { locale, t } = await getTranslator();
  const fine = locale === 'bn' ? 'en' : undefined;
  const back = { href: '/pharmacies', label: t('All pharmacies') };

  const mayReadLocation = permissions.includes('maps.read');
  const mayUpload = permissions.includes('medicines.upload');
  const maySeeAudit = permissions.includes('shop_audit.read');
  const [result, uploadContext] = await Promise.all([
    loadShop(id, mayReadLocation),
    mayUpload ? loadUploadContext(id) : null,
  ]);
  if (!result.ok) {
    return (
      <>
        <PageHero eyebrow={t('Pharmacies')} title={t('Pharmacy')} back={back} />
        <div className="admin-stack">
          <ErrorNotice message={result.message} t={t} />
        </div>
      </>
    );
  }
  if (result.bundle === null) notFound();

  const { detail, cases, notes, casesFollowed, olderNotesWithheld, location } = result.bundle;
  const { shop } = detail;

  const hasCoordinates = location !== null && hasPlottableCoordinates(location);
  const plottable = location !== null && isPlottable(location, noLocationConsent, result.nowMs);

  return (
    <>
      <PageHero
        eyebrow={t('Pharmacy')}
        title={shop.name}
        back={back}
        lead={t('Joined Muthoy on {date}.', { date: formatHumanDate(shop.createdAt, t) })}
        meta={
          <>
            <PlanBadge tier={detail.tier} t={t} />
            <ShopAccessBadge status={shop.commercialStatus} t={t} />
            <span className="admin-hero-chip">
              <Icon name="phone" size={14} />
              {formatPhone(shop.phone)}
            </span>
          </>
        }
        actions={
          mayUpload || maySeeAudit ? (
            <>
              {mayUpload ? (
                <a href={'#' + MEDICINE_UPLOAD_ANCHOR} className="admin-button" data-variant="primary">
                  <Icon name="plus" size={18} />
                  {t('Add medicines')}
                </a>
              ) : null}
              {/* A-02: the per-shop audit view (`/audit?shop=`) is granted by
                  shop_audit.read, which the nav's Audit entry (audit.read) does
                  not cover — so for `support` this link is the ONLY way in.
                  Presentation only: /audit re-checks the permission server-side
                  either way. */}
              {maySeeAudit ? (
                <Link href={`/audit?shop=${shop.id}`} className="admin-button" data-variant="ghost">
                  <Icon name="audit" size={18} />
                  {t('See who changed what')}
                </Link>
              ) : null}
            </>
          ) : null
        }
      />
      <div className="admin-stack">
        <ShopFigures
          accessEndsAt={detail.accessEndsAt}
          activeStaffCount={detail.activeStaffCount}
          saleCountToday={detail.saleCountToday}
          cases={cases}
          nowMs={result.nowMs}
          t={t}
        />

        <ShopProfileCards
          detail={detail}
          mayOpenAccount={permissions.includes('accounts.read')}
          nowMs={result.nowMs}
          fineLang={fine}
          t={t}
        />

        {mayUpload ? <MedicineUploadCard shop={shop} context={uploadContext} t={t} /> : null}

        <ShopPeopleCard memberships={detail.memberships} fineLang={fine} t={t} />

        <ShopSupportCard
          cases={cases}
          notes={notes}
          casesFollowed={casesFollowed}
          olderNotesWithheld={olderNotesWithheld}
          maySeeSupport={permissions.includes('support.read')}
          mayOpenCase={permissions.includes('support.write')}
          shopId={shop.id}
          fineLang={fine}
          t={t}
        />

        <ShopLocationCard
          mayReadLocation={mayReadLocation}
          plottable={plottable}
          hasCoordinates={hasCoordinates}
          district={location?.district ?? null}
          capturedAt={location?.locationCapturedAt ?? null}
          plan={shop.plan}
          fineLang={fine}
          t={t}
        />

        <Disclosure summary={t('Technical details')}>
          <KeyValueList
            columns={1}
            items={technicalRows(detail).map((row) => ({
              id: row.id,
              label: <span lang={fine}>{row.label}</span>,
              value: <span lang={fine}>{row.value}</span>,
              wide: row.id === 'members',
            }))}
          />
        </Disclosure>
      </div>
    </>
  );
}
