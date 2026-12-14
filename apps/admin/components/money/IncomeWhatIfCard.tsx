// The subscription-income what-if, server half. Synchronous, receives `t`.
//
// It turns the two figures the page already holds (the monthly run rate and
// the number of priced subscriptions behind it) into one formatted figure per
// slider position, and hands only those strings (and the plain paisa numbers
// for the bar lengths) to the client component. Nothing is stored. No shared
// constant holds an authoritative plan price, so each extra payer is assumed
// to pay today's AVERAGE, and the card says so.

import { formatMoney, formatNumber } from '@muthoy/utils';
import { asPaisa } from '@muthoy/types';
import type { Translate } from '../../i18n/translate';
import { whatIfSteps } from '../../lib/adminIncomePresentation';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';
import KeyValueList from '../ui/KeyValueList';
import IncomeWhatIf from './IncomeWhatIf';

interface IncomeWhatIfCardProps {
  /** Today's monthly run rate, in paisa. */
  monthlyPaisa: number;
  /** How many priced subscriptions make up that figure. */
  pricedCount: number;
  t: Translate;
}

export default function IncomeWhatIfCard({ monthlyPaisa, pricedCount, t }: IncomeWhatIfCardProps) {
  const steps = whatIfSteps({ monthlyPaisa, pricedCount });
  const first = steps[0];

  return (
    <Card
      id="income-what-if"
      icon="sparkle"
      title={t('What if more pharmacies paid?')}
      description={t('An illustration only. Nothing is saved, and it is not a forecast.')}
    >
      {first === undefined ? (
        <EmptyState
          illustration="chart"
          title={t('Nothing to project yet')}
          message={t('No subscription has a price today. The illustration starts once one does.')}
        />
      ) : (
        <div className="grid gap-4">
          <KeyValueList
            items={[
              { id: 'payers', label: t('Paying pharmacies today'), value: formatNumber(pricedCount) },
              {
                id: 'monthly',
                label: t('Each month today'),
                value: formatMoney(asPaisa(first.monthlyPaisa)),
                isMoney: true,
              },
              {
                id: 'average',
                label: t('Average per paying pharmacy'),
                value: formatMoney(asPaisa(first.averagePaisa)),
                isMoney: true,
              },
            ]}
          />
          <p className="text-sm text-midGray">
            {t('Each extra pharmacy is counted at today’s average price.')}
          </p>
          <IncomeWhatIf
            monthly={steps.map((step) => formatMoney(asPaisa(step.monthlyPaisa)))}
            yearly={steps.map((step) => formatMoney(asPaisa(step.yearlyPaisa)))}
            monthlyPaisa={steps.map((step) => step.monthlyPaisa)}
            sliderLabel={t('More paying pharmacies')}
            inputLabel={t('Or type a number')}
            todayLabel={t('Today')}
            monthlyLabel={t('Each month')}
            yearlyLabel={t('Each year')}
            withMoreTemplate={t('With {count} more paying pharmacies:', { count: '{count}' })}
          />
        </div>
      )}
    </Card>
  );
}
