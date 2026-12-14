// The result of a form post on /admins or /settings, said plainly.
//
// Rendered ONLY when the URL carries an outcome (lib/adminOutcomes.ts reads
// it). The two fixed sentences of that module stay word for word, marked as
// English fine print; the plain headline beside them never says "nothing
// changed". Only the unrecorded write is an alert: it is the one the reader
// must not retry.

import type { Translate } from '../../i18n/translate';
import { OUTCOME_SENTENCES } from '../../lib/adminOutcomes';
import OutcomeBanner from '../ui/OutcomeBanner';

interface ControlOutcomeProps {
  /** What `outcomeNote(...)` returned. */
  note: string | null;
  /** The page's own success sentences (English) -> the plain headline to show. */
  successTitles: Readonly<Record<string, string>>;
  fineLang: string | undefined;
  t: Translate;
}

export default function ControlOutcome({ note, successTitles, fineLang, t }: ControlOutcomeProps) {
  if (note === null) return null;
  if (note === OUTCOME_SENTENCES.applied_unrecorded) {
    return (
      <OutcomeBanner tone="problem" title={t('The change was made, but it was not written to the activity log.')}>
        <p className="m-0">{t('Do not try again. Tell the technical person.')}</p>
        <p className="m-0" lang={fineLang}>{note}</p>
      </OutcomeBanner>
    );
  }
  if (note === OUTCOME_SENTENCES.failed) {
    return (
      <OutcomeBanner tone="attention" title={t('We could not confirm the change.')}>
        <p className="m-0">{t('Check the page below before you try again.')}</p>
        <p className="m-0" lang={fineLang}>{note}</p>
      </OutcomeBanner>
    );
  }
  const title = Object.hasOwn(successTitles, note) ? successTitles[note] : undefined;
  return <OutcomeBanner tone="success" title={title ?? t('Saved.')} />;
}
