// The result of a support form post, at the top of the page (redesign
// 2026-12-14). The page passes `outcomeNote(...)`'s answer through unchanged:
// a success sentence (already translated by the page), or one of the two
// fixed sentences from lib/adminOutcomes.ts. Those two are shared by every
// page and keep their exact English; they are shown under a plain headline of
// this page's own, and marked English when the dictionary has no Bengali yet.

import { translatorLocale, type Translate } from '../../i18n/translate';
import { OUTCOME_SENTENCES } from '../../lib/adminOutcomes';
import OutcomeBanner from '../ui/OutcomeBanner';

interface SupportOutcomeProps {
  notice: string | null;
  t: Translate;
}

export default function SupportOutcome({ notice, t }: SupportOutcomeProps) {
  if (notice === null) return null;

  const isFailed = notice === OUTCOME_SENTENCES.failed;
  const isUnrecorded = notice === OUTCOME_SENTENCES.applied_unrecorded;
  if (!isFailed && !isUnrecorded) {
    return <OutcomeBanner tone="success" title={notice} />;
  }

  const sentence = t(notice);
  const isUntranslated = translatorLocale(t) === 'bn' && sentence === notice;
  const detail = <p lang={isUntranslated ? 'en' : undefined}>{sentence}</p>;

  return isFailed ? (
    <OutcomeBanner tone="problem" title={t('The change could not be confirmed.')}>
      {detail}
    </OutcomeBanner>
  ) : (
    <OutcomeBanner tone="attention" title={t('Saved, but not written to the activity log.')}>
      {detail}
    </OutcomeBanner>
  );
}
