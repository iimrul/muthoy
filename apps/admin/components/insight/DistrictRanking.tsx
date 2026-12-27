import type { Translate } from '../../i18n/translate';
import { districtListHref, type DistrictCount } from '../../lib/adminInsight';
import { formatCount } from '../../lib/adminViews';
import RankedBars from '../charts/RankedBars';
import { EmptyState } from '../PageParts';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';

// /maps — registered pharmacies per district, largest first, with the full
// table behind "Show numbers". A synchronous server component: the page passes
// the counts it already derived from the rows it read, and its translator.
//
// WHAT IT PUBLISHES: how many pharmacies each district holds, from the
// district column only — never a coordinate, never a name. Every role that may
// open /maps also holds `shops.read`, and the pharmacy list already shows
// each pharmacy's district, so these counts add nothing a reader of this page
// could not already see.

interface DistrictRankingProps {
  counts: readonly DistrictCount[];
  t: Translate;
}

/** How many districts the bars show; the table always has every one. */
const TOP_DISTRICTS = 8;

export default function DistrictRanking({ counts, t }: DistrictRankingProps) {
  const heading = t('Pharmacies by district');
  const named = counts.filter((entry) => entry.district !== null);
  const top = named[0];
  const second = named[1];
  const takeaway =
    top === undefined
      ? undefined
      : second !== undefined && second.count === top.count
        ? t('{count} districts have pharmacies.', { count: formatCount(named.length) })
        : t('{district} has the most pharmacies: {count}.', {
            district: top.district ?? '',
            count: formatCount(top.count),
          });

  return (
    <Card
      id="districts"
      title={heading}
      description={t('Every registered pharmacy, whatever the filters above. Select a district to see its pharmacies.')}
      icon="map-pin"
    >
      {counts.length === 0 ? (
        <EmptyState illustration="chart" message={t('No pharmacies have registered yet.')} />
      ) : (
        <>
          {takeaway === undefined ? null : <p className="admin-chart-takeaway">{takeaway}</p>}
          <RankedBars
            label={heading}
            limit={TOP_DISTRICTS}
            items={counts.map((entry) => ({
              label: entry.district ?? t('No district given'),
              value: entry.count,
              display: formatCount(entry.count),
              ...(entry.district === null ? {} : { href: districtListHref(entry.district) }),
            }))}
          />
          <Disclosure summary={t('Show numbers')} variant="plain">
            <div className="admin-table-scroll admin-chart-table" role="region" aria-label={heading} tabIndex={0}>
              <table>
                <caption className="sr-only">{heading}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('District')}</th>
                    <th scope="col" className="admin-num">
                      {t('Pharmacies')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {counts.map((entry) => (
                    <tr key={entry.district ?? ''}>
                      <th scope="row" className="admin-chart-period">
                        {entry.district ?? t('No district given')}
                      </th>
                      <td className="admin-num font-sans tabular-nums">{formatCount(entry.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Disclosure>
        </>
      )}
    </Card>
  );
}
