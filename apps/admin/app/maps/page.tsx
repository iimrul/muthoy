import Link from 'next/link';
import DistrictRanking from '../../components/insight/DistrictRanking';
import ErrorNotice from '../../components/ErrorNotice';
import MapLoader from '../../components/map/MapLoader';
import { EmptyState, FilterForm } from '../../components/PageParts';
import Callout from '../../components/ui/Callout';
import Card from '../../components/ui/Card';
import Disclosure from '../../components/ui/Disclosure';
import Icon from '../../components/ui/Icon';
import PageHero from '../../components/ui/PageHero';
import type { Translate } from '../../i18n/translate';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { parseListQuery } from '../../lib/adminFilters';
import {
  applyMapFilters,
  MAP_STATUS_NONE,
  MAP_TILE_ATTRIBUTION_ENV,
  MAP_TILE_URL_ENV,
  mapConfiguration,
  mapDistricts,
  markerColorForPlan,
  noLocationConsent,
  type MapConfiguration,
} from '../../lib/adminGeo';
import { districtCounts, type DistrictCount } from '../../lib/adminInsight';
import { getTranslator } from '../../lib/adminLocale';
import { listShopLocations } from '../../lib/adminPlatformQueries';
import { knownOrHumanized } from '../../lib/adminPresentation';
import { SUBSCRIPTION_STATUS_FILTERS } from '../../lib/adminSubscriptionViews';
import { featureState } from '../../lib/adminSettings';
import { formatCount, statusLabel } from '../../lib/adminViews';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.6 — Maps.
//
// THE SHIPPED STATE IS AN EMPTY STATE, and it says which gate it is waiting on.
// Two separate things block a marker, and the page reports whichever one is
// actually in the way:
//
//   gate E14  no approved tile provider, so no tile is requested at all;
//   gate E13  no versioned, revocable location-consent record, so no coordinate
//             is plotted even where one exists.
//
// lib/adminGeo.ts decides; this page renders what it decided. MapLoader — and
// therefore Leaflet — is reached ONLY in the `ready` branch, so in the shipped
// configuration the dynamic import is never triggered and no third-party
// request is possible.

export const dynamic = 'force-dynamic';

type MapsResult =
  | {
      ok: true;
      configuration: MapConfiguration;
      shopsRead: number;
      shopsMatched: number;
      districts: readonly string[];
      /** Every pharmacy read, per district: the district column only. */
      byDistrict: readonly DistrictCount[];
    }
  | { ok: false; message: string };

async function loadMap(filters: { district?: string; status?: string }): Promise<MapsResult> {
  try {
    const rows = await listShopLocations();
    // §8.6's filters, applied BEFORE the consent gate (Gate 5 finding 17), so
    // the withheld count describes the same population the map describes.
    const matched = applyMapFilters(rows, filters);
    return {
      ok: true,
      shopsRead: rows.length,
      shopsMatched: matched.length,
      // The options come from every shop, not from the filtered set — a filter
      // whose own options vanish once applied cannot be cleared.
      districts: mapDistricts(rows),
      byDistrict: districtCounts(rows),
      configuration: mapConfiguration({
        tileUrl: process.env[MAP_TILE_URL_ENV],
        tileAttribution: process.env[MAP_TILE_ATTRIBUTION_ENV],
        rows: matched,
        // The shipped source. There is no consent table, so there is no record.
        consent: noLocationConsent,
        nowMs: Date.now(),
      }),
    };
  } catch (error: unknown) {
    console.error('[admin] the map failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

interface MapsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** "2 pharmacies have a coordinate on record and are being withheld." */
function withheldSentence(count: number, t: Translate): string {
  return count === 1
    ? t('1 pharmacy has a coordinate on record and is being withheld.')
    : t('{count} pharmacies have a coordinate on record and are being withheld.', { count });
}

export default async function MapsPage({ searchParams }: MapsPageProps) {
  try {
    await requireAdminPermission('maps.read');
  } catch (error: unknown) {
    console.error('[admin] map denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  // Gate names and exact rules stay English fine print, marked for a screen reader.
  const fine = locale === 'bn' ? 'en' : undefined;
  const heroWords = {
    eyebrow: t('Insight'),
    title: t('Maps'),
    lead: t('Where pharmacies are. A pharmacy is shown only with its owner’s agreement.'),
  };

  // §8.11's flag, with a real consumer. Three-valued on purpose: `unknown`
  // means the settings store could not be read, which is a different thing
  // from somebody having switched the page off.
  const flag = await featureState('flag.maps_enabled');
  if (flag === 'disabled') {
    return (
      <>
        <PageHero {...heroWords} />
        <div className="admin-stack">
          <EmptyState
            illustration="none"
            title={t('The map is switched off')}
            message={t('The map is switched off in Settings. Nothing is hidden by this page itself.')}
            action={
              <Link href="/settings" className="admin-button" data-variant="secondary">
                {t('Open Settings')}
              </Link>
            }
          />
        </div>
      </>
    );
  }
  if (flag === 'unknown') {
    return (
      <>
        <PageHero {...heroWords} />
        <div className="admin-stack">
          <ErrorNotice
            message={'The settings store could not be read, so the map was not loaded. The map has not been switched off.'}
            t={t}
          />
        </div>
      </>
    );
  }

  // The filters go through the SHARED schema, so a crafted district or status
  // is refused before any read rather than reaching an equality comparison.
  const raw = await searchParams;
  const parsed = parseListQuery(raw);
  if (!parsed.ok) {
    return (
      <>
        <PageHero {...heroWords} />
        <div className="admin-stack">
          <Callout tone="problem" role="alert" title={t('This filter cannot be used')}>
            <p>{t('Clear the filters and choose again.')}</p>
            <p lang={fine}>{parsed.message} Nothing was queried.</p>
          </Callout>
          <p>
            <Link href="/maps" className="admin-button" data-variant="secondary">
              {t('Clear')}
            </Link>
          </p>
        </div>
      </>
    );
  }

  const result = await loadMap({
    district: parsed.query.district,
    status: parsed.query.status,
  });
  if (!result.ok) {
    return (
      <>
        <PageHero {...heroWords} />
        <div className="admin-stack">
          <ErrorNotice message={result.message} t={t} />
        </div>
      </>
    );
  }

  const { configuration, shopsRead, shopsMatched, districts, byDistrict } = result;
  const isFiltered = shopsMatched !== shopsRead;
  const withheld = configuration.withheldForConsent;

  return (
    <>
      <PageHero
        {...heroWords}
        meta={
          <>
            <span className="admin-hero-chip">
              <Icon name="store" size={14} />
              {shopsRead === 1
                ? t('1 pharmacy registered')
                : t('{count} pharmacies registered', { count: formatCount(shopsRead) })}
            </span>
            {isFiltered ? (
              <span className="admin-hero-chip">
                <Icon name="filter" size={14} />
                {t('{count} match the filters', { count: formatCount(shopsMatched) })}
              </span>
            ) : null}
          </>
        }
      />

      <div className="admin-stack">
        <FilterForm
          title={t('Filter the map')}
          t={t}
          selects={[
            {
              name: 'district',
              label: t('District'),
              value: parsed.query.district ?? '',
              options: [
                { value: '', label: t('Any district') },
                ...districts.map((district) => ({ value: district, label: district })),
              ],
            },
            {
              name: 'status',
              label: t('Subscription status'),
              value: parsed.query.status ?? '',
              // GATE 5 DELTA FINDING 6: these were `active` and `suspended` —
              // the shop's COMMERCIAL status under a subscription label, so the
              // trialing, past_due, grace, canceled and expired cohorts could
              // not be asked for, and a trialing pharmacy answered to "active".
              // The list is §8.3's, so the two pages cannot drift. The VALUES
              // stay the stored keys; only the words a person reads change.
              options: [
                { value: '', label: t('Any status') },
                ...SUBSCRIPTION_STATUS_FILTERS.map((status) => ({
                  value: status,
                  label: t(knownOrHumanized(status, statusLabel(status))),
                })),
                { value: MAP_STATUS_NONE, label: t('No subscription') },
              ],
            },
          ]}
        />

        <Card
          id="map"
          title={t('Pharmacy map')}
          description={t('Each dot is one pharmacy whose owner agreed to share its location.')}
          icon="maps"
        >
          {configuration.status === 'ready' ? (
            <div className="admin-group">
              <MapLoader
                tileUrl={configuration.tileUrl}
                tileAttribution={configuration.tileAttribution}
                markers={configuration.markers}
                words={{
                  loading: t('Loading the pharmacy map…'),
                  label:
                    configuration.markers.length === 1
                      ? t('Pharmacy map showing 1 location.')
                      : t('Pharmacy map showing {count} locations.', { count: configuration.markers.length }),
                  open: t('Open this pharmacy'),
                  failed: t('The map could not be loaded.'),
                  zoomIn: t('Zoom in'),
                  zoomOut: t('Zoom out'),
                  planByColor: planLinesByColor(t),
                }}
              />
              <MapLegend t={t} />
              <p className="admin-chart-note">
                {configuration.markers.length === 1
                  ? t('1 location is plotted.')
                  : t('{count} locations are plotted.', { count: configuration.markers.length })}
                {withheld > 0
                  ? ' '
                    + (withheld === 1
                      ? t('1 further pharmacy has a coordinate but no consent record, and is not shown.')
                      : t('{count} further pharmacies have a coordinate but no consent record, and are not shown.', {
                          count: withheld,
                        }))
                  : ''}
              </p>
            </div>
          ) : (
            <EmptyState
              illustration="locked"
              title={
                configuration.status === 'tile_provider_unset'
                  ? t('The map is not switched on yet')
                  : t('No pharmacy has shared its location yet')
              }
              message={
                configuration.status === 'tile_provider_unset'
                  ? t('A map provider has to be approved first. Until then no map is loaded and no location is sent anywhere.')
                  : t('A pharmacy appears here only after its owner agrees to share its location.')
              }
            >
              <p className="admin-chart-note">
                {withheld > 0
                  ? withheldSentence(withheld, t)
                  : t('No pharmacy has a coordinate on record, so nothing is being withheld. Nothing in the mobile app captures one today.')}
              </p>
              <Disclosure summary={t('Technical details')} variant="plain">
                <span lang={fine}>{configuration.reason}</span>
              </Disclosure>
            </EmptyState>
          )}
        </Card>

        <DistrictRanking counts={byDistrict} t={t} />
      </div>
    </>
  );
}

/**
 * The popup's plan line for each marker colour (the colours lib/adminGeo.ts
 * gives the plans), so a reader who cannot tell the colours apart still reads
 * the plan. Grey is also the colour of a plan with no colour of its own, as in
 * the key below.
 */
function planLinesByColor(t: Translate): Readonly<Record<string, string>> {
  return {
    [markerColorForPlan('pro')]: t('Plan: {plan}', { plan: t('Pro') }),
    [markerColorForPlan('ultra')]: t('Plan: {plan}', { plan: t('Ultra') }),
    [markerColorForPlan('free')]: t('Plan: {plan}', { plan: t('Free') }),
  };
}

/** What a marker's colour means. Colour never alone: every swatch has its word. */
function MapLegend({ t }: { t: Translate }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-midGray" aria-label={t('Map key')}>
      <li className="inline-flex items-center gap-2">
        <span className="admin-share-swatch" data-series="1" aria-hidden="true" />
        {t('Pro')}
      </li>
      <li className="inline-flex items-center gap-2">
        <span className="admin-share-swatch" data-series="4" aria-hidden="true" />
        {t('Ultra')}
      </li>
      <li className="inline-flex items-center gap-2">
        <span className="admin-share-swatch bg-midGray" aria-hidden="true" />
        {t('Free')}
      </li>
    </ul>
  );
}
