// A subscription plan as a pill: Free is plain, Pro is tinted green, Ultra is
// solid green with a sparkle. The shape and the word carry the meaning; the
// colour only reinforces it.
//
//   <PlanBadge tier={row.tier} t={t} />

import { knownOrHumanized, planKey, type PlanKey } from '../../lib/adminPresentation';
import { tierLabel } from '../../lib/adminViews';
import { ENGLISH, type Translate } from '../../i18n/translate';
import Icon, { type IconName } from './Icon';

const PLAN_ICONS: Readonly<Record<PlanKey, IconName | null>> = {
  free: null,
  pro: 'check',
  ultra: 'sparkle',
  other: null,
};

interface PlanBadgeProps {
  /** The stored tier key: `free`, `pro` or `ultra`. */
  tier: string;
  t?: Translate;
}

export default function PlanBadge({ tier, t = ENGLISH }: PlanBadgeProps) {
  const key = planKey(tier);
  const icon = PLAN_ICONS[key];

  return (
    <span className="admin-plan" data-plan={key}>
      {icon === null ? null : <Icon name={icon} size={14} />}
      {t(knownOrHumanized(tier, tierLabel(tier)))}
    </span>
  );
}
