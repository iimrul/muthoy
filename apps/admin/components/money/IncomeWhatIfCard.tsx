// The subscription-income what-if, server half. Synchronous, receives `t`.
//
// It turns the two figures the page already holds (the monthly run rate and
// the number of owners whose priced subscriptions make it up) into one
// formatted figure per slider position, and hands only those strings (and the
// plain paisa numbers for the bar lengths) to the client component. Nothing is
// stored.
//
// Each extra owner is assumed to pay today's AVERAGE, and the card says so.
// That is a choice, not a gap: plan_offerings does hold every plan's price,
// but an extra owner could take any plan on any cycle, and the average is the
// mix owners actually chose (lib/adminIncomePresentation.ts has the rest).
// The card is empty when NOBODY pays for a plan right now: the run rate leaves
// out the plans an admin gave for free, so they are not counted here either.
// When owners DO pay but no plan of theirs has a price, it says that instead.
//
// The unit is the OWNER: one subscription per owner account, and one owner's
// plan can cover several pharmacies, which the card states under the average.

import { formatMoney, formatNumber } from '@muthoy/utils';
import { asPaisa } from '@muthoy/types';
import type { Translate } from '../../i18n/translate';
import {
  WHAT_IF_MAX_MORE,
  hasOnlyUnpricedPlans,
  hasSomeUnpricedPlans,
  whatIfSteps,
} from '../../lib/adminIncomePresentation';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';
import KeyValueList from '../ui/KeyValueList';
import IncomeWhatIf from './IncomeWhatIf';

interface IncomeWhatIfCardProps {
  /** Today's monthly run rate, in paisa. */
  monthlyPaisa: number;
  /** How many owners' priced subscriptions make up that figure. */
  pricedCount: number;
  /** How many paying owners' plans matched no price, so add nothing to it. */
  unpricedCount: number;
  t: Translate;
}

export default function IncomeWhatIfCard({ monthlyPaisa, pricedCount, unpricedCount, t }: IncomeWhatIfCardProps) {
  const steps = whatIfSteps({ monthlyPaisa, pricedCount }, WHAT_IF_MAX_MORE);
  const first = steps[0];
  // The owner count below is the PRICED owners only, because those are what
  // the figures are worked out from. When others pay for plans with no price,
  // a short line under the count says how many are left out, so the count does
  // not read as fewer owners paying than really do.
  const payers = formatNumber(pricedCount);
  const unpricedNote = hasSomeUnpricedPlans(pricedCount, unpricedCount)
    ? unpricedCount === 1
      ? t('1 more paid plan has no price and is not counted.')
      : t('{count} more paid plans have no price and are not counted.', { count: formatNumber(unpricedCount) })
    : undefined;

  return (
    <Card
      id="income-what-if"
      icon="sparkle"
      title={t('What if more owners paid?')}
      description={t('An illustration only. Nothing is saved, and it is not a forecast.')}
    >
      {first === undefined ? (
        <EmptyState
          illustration="chart"
          title={t('Nothing to project yet')}
          message={
            hasOnlyUnpricedPlans(pricedCount, unpricedCount)
              ? t('Some paid plans have no price, so there is nothing to work from.')
              : t('Nobody pays for a plan right now, so there is nothing to work from. Plans an admin gave for free are not counted.')
          }
        />
      ) : (
        <div className="grid gap-4">
          <KeyValueList
            items={[
              // "Paying", not "on a paid plan": the dashboard's tile of that
              // name counts the plans an admin gave as well, and these do not.
              // A count, not money: never in the money face.
              {
                id: 'payers',
                label: t('Owners paying for a plan now'),
                value:
                  unpricedNote === undefined ? (
                    payers
                  ) : (
                    <>
                      {payers}
                      <span className="admin-field-hint mt-1 block">{unpricedNote}</span>
                    </>
                  ),
              },
              {
                id: 'monthly',
                label: t('Subscription income each month now'),
                value: formatMoney(asPaisa(first.monthlyPaisa)),
                isMoney: true,
              },
              {
                id: 'average',
                label: t('Average each owner pays a month'),
                // CLAUDE.md rule 6: the money alone is in the money face; the
                // sentence under it is text, so `isMoney` is not set on the row.
                value: (
                  <>
                    <span className="font-mono">{formatMoney(asPaisa(first.averagePaisa))}</span>
                    <span className="admin-field-hint mt-1 block">
                      {t('One owner’s plan can cover several pharmacies.')}
                    </span>
                  </>
                ),
              },
            ]}
          />
          <p className="text-sm text-midGray">
            {t('Each extra owner is counted at today’s average.')}{' '}
            {t('Plans an admin gave for free are not counted.')}
          </p>
          <IncomeWhatIf
            monthly={steps.map((step) => formatMoney(asPaisa(step.monthlyPaisa)))}
            yearly={steps.map((step) => formatMoney(asPaisa(step.yearlyPaisa)))}
            monthlyPaisa={steps.map((step) => step.monthlyPaisa)}
            sliderLabel={t('More paying owners')}
            inputLabel={t('Or type how many more owners (0 to {max})', { max: formatNumber(WHAT_IF_MAX_MORE) })}
            todayLabel={t('Today')}
            monthlyLabel={t('Each month (estimate)')}
            yearlyLabel={t('Each year (estimate)')}
            leadToday={t('Today:')}
            leadOne={t('If 1 more owner paid:')}
            leadMany={t('If {count} more owners paid:', { count: '{count}' })}
          />
        </div>
      )}
    </Card>
  );
}
