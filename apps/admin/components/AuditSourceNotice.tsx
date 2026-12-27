// Batch 3 §8.9 round 11 — which audit SOURCE answered, stated on every view.
//
// ROUND 11 FINDING 5. Four pages rendered the in-process ring buffer as though
// it were the platform's audit history: `/audit`, `/admins`, `/support` and
// `/subscriptions`. A durable sink had been written and never read, so the
// history a reader saw was whatever this process had done since it started —
// different on another instance, empty after a restart.
//
// They now read `admin_audit_log`. This component is the other half of that
// change: a reader must be able to tell a complete history from a partial one
// WITHOUT reading the code. So the durable case says so quietly, and the
// failed case says so loudly — it is never silent, and the fallback never
// passes itself off as the record.
//
// `role="status"` on the warning: an operator using a screen reader has the
// same right to know the view is partial.
//
// 2026-12-08 redesign. The quiet case is now a small green "Complete history"
// badge, with the exact source (table name, the stderr record) one click away
// under "Technical details" — still in the page's HTML, just not in the
// reader's way. The loud case is an amber note with the same words as before.

import { ENGLISH, translatorLocale, type Translate } from '../i18n/translate';
import Callout from './ui/Callout';
import Disclosure from './ui/Disclosure';
import StatusBadge from './ui/StatusBadge';

interface AuditSourceNoticeProps {
  /** `AuditHistory.unavailable` — null when the durable read succeeded. */
  unavailable: string | null;
  t?: Translate;
}

export default function AuditSourceNotice({ unavailable, t = ENGLISH }: AuditSourceNoticeProps) {
  if (unavailable === null) {
    return (
      <div className="admin-source">
        <StatusBadge tone="good" label={t('Complete history')} />
        <Disclosure summary={t('Technical details')} variant="plain">
          {/* Fine print for an engineer: it stays English in both languages. */}
          <p lang="en">
            Read from the durable <code>admin_audit_log</code> table, newest first. The structured
            stderr line remains the record of account.
          </p>
        </Disclosure>
      </div>
    );
  }

  const sentence = t(unavailable);
  // A sentence the Bengali dictionary does not have comes back in English: it
  // is then marked as English, so a screen reader pronounces it as such.
  const isUntranslated = translatorLocale(t) === 'bn' && sentence === unavailable;

  return (
    <div className="admin-source">
      <Callout tone="attention" role="status" title={t('Not the full history.')}>
        <span lang={isUntranslated ? 'en' : undefined}>{sentence}</span>
      </Callout>
    </div>
  );
}
