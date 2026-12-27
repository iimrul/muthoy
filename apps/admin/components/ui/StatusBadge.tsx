// A status as a small pill: an icon AND a word, never colour alone.
//
// Two ways to use it:
//
//   <StatusBadge status={row.status} t={t} />            a stored status key
//   <StatusBadge tone="good" label={t('All clear')} />   your own word
//
// With `status`, the word comes from `statusLabel` and the colour from
// `statusTone`, so the raw key (`past_due`) is never printed and a status
// keeps one colour on every page.

import { knownOrHumanized, statusTone, type Tone } from '../../lib/adminPresentation';
import { statusLabel } from '../../lib/adminViews';
import { ENGLISH, type Translate } from '../../i18n/translate';
import Icon, { type IconName } from './Icon';

const TONE_ICONS: Readonly<Record<Tone, IconName>> = {
  good: 'check',
  attention: 'alert',
  problem: 'x',
  neutral: 'minus',
  info: 'info',
};

interface StatusBadgeProps {
  /** A stored status key. Humanised and translated here. */
  status?: string;
  /** The word to show, already translated. Wins over `status`. */
  label?: string;
  /** The colour family. Derived from `status` when omitted. */
  tone?: Tone;
  /** A different icon for this tone, when one fits the meaning better. */
  icon?: IconName;
  t?: Translate;
}

export default function StatusBadge({ status, label, tone, icon, t = ENGLISH }: StatusBadgeProps) {
  const resolvedTone: Tone = tone ?? (status === undefined ? 'neutral' : statusTone(status));
  const word =
    label ?? (status === undefined ? t('Unknown') : t(knownOrHumanized(status, statusLabel(status))));

  return (
    <span className="admin-badge" data-tone={resolvedTone}>
      <Icon name={icon ?? TONE_ICONS[resolvedTone]} size={14} />
      {word}
    </span>
  );
}
