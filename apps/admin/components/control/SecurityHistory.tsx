// §8.8's SECURITY HISTORY on /admins (Gate 5 finding 15), as a timeline.
//
// Look only. The entries are what the page already reads: the DURABLE log,
// filtered by the same three action families through lib/adminAuditViews.ts,
// so this card and the Audit page cannot disagree about what an entry is. The
// plain event names come from lib/adminAuditPresentation.ts (the Audit page's
// own words). The complete table — raw action names, whether the actor was
// verified, the detail column — stays under "Technical details".

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import type { AdminAuditEntry } from '../../lib/adminAudit';
import { auditActionWord, auditOutcomeTone, auditOutcomeWord } from '../../lib/adminAuditPresentation';
import { formatAuditMeta } from '../../lib/adminAuditViews';
import { formatRelativeTime } from '../../lib/adminPresentation';
import { formatDhakaDateTime } from '../../lib/adminViews';
import AuditSourceNotice from '../AuditSourceNotice';
import DataTable, { type DataColumn } from '../DataTable';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import Icon from '../ui/Icon';
import Timeline from '../ui/Timeline';

/** How many events the timeline draws. The table under "Technical details" has all of them. */
const TIMELINE_LIMIT = 12;

interface SecurityHistoryProps {
  entries: readonly AdminAuditEntry[];
  /** The audit store's "not the full history" sentence, or null. */
  unavailable: string | null;
  nowMs: number;
  fineLang: string | undefined;
  t: Translate;
}

/** Every field the row DISPLAYS, so two genuinely different events cannot share a key. */
function entryKey(entry: AdminAuditEntry): string {
  return [
    entry.at,
    entry.actor,
    entry.role ?? '',
    entry.action,
    entry.target ?? '',
    entry.outcome,
    JSON.stringify(entry.meta),
  ].join('|');
}

function columns(fineLang: string | undefined, t: Translate): DataColumn<AdminAuditEntry>[] {
  const fine = (text: string) => <span lang={fineLang}>{text}</span>;
  return [
    { heading: t('When'), cell: (entry) => fine(formatDhakaDateTime(entry.at)) },
    { heading: t('Who'), cell: (entry) => fine(entry.actor) },
    { heading: t('Checked'), cell: (entry) => fine(entry.actorVerified ? 'verified session' : 'claimed, unverified') },
    { heading: t('Role'), cell: (entry) => fine(entry.role ?? '—') },
    { heading: t('Action'), cell: (entry) => fine(entry.action) },
    { heading: t('For'), cell: (entry) => fine(entry.target ?? '—') },
    { heading: t('Result'), cell: (entry) => fine(entry.outcome) },
    { heading: t('Details'), cell: (entry) => fine(formatAuditMeta(entry)) },
  ];
}

function eventBody(entry: AdminAuditEntry, t: Translate): string {
  // A failed sign-in carries the name somebody TYPED, so it is not said to be
  // that person: "Name typed", not "By".
  const who = entry.actorVerified ? t('By {name}', { name: entry.actor }) : t('Name typed: {name}', { name: entry.actor });
  const result = auditOutcomeWord(entry.outcome, t).text;
  const parts = entry.target === null ? [who, result] : [who, t('For {name}', { name: entry.target }), result];
  return parts.join(' · ');
}

export default function SecurityHistory({ entries, unavailable, nowMs, fineLang, t }: SecurityHistoryProps) {
  const shown = entries.slice(0, TIMELINE_LIMIT);
  return (
    <Card
      id="security-history"
      icon="audit"
      title={t('Security history')}
      description={t('Role changes, sign-ins and sign-outs, newest first. Refused attempts are kept too.')}
      action={
        <Link href="/audit" prefetch={false} className="admin-link">
          {t('Open the activity log')}
          <Icon name="arrow-right" size={16} />
        </Link>
      }
    >
      <AuditSourceNotice unavailable={unavailable} t={t} />
      {entries.length === 0 ? (
        <EmptyState illustration="clear" message={t('No role change, sign-in or sign-out has been recorded yet.')} />
      ) : (
        <>
          <Timeline
            label={t('Security history')}
            items={shown.map((entry) => ({
              id: entryKey(entry),
              title: auditActionWord(entry.action, t).text,
              time: formatRelativeTime(entry.at, new Date(nowMs), t),
              body: eventBody(entry, t),
              tone: auditOutcomeTone(entry.outcome),
            }))}
          />
          {entries.length > shown.length ? (
            <p className="m-0 mt-3 text-sm text-midGray">
              {t('Showing the {shown} most recent of {total}.', { shown: shown.length, total: entries.length })}
            </p>
          ) : null}
          <div className="mt-4">
            <Disclosure summary={t('Technical details')}>
              <DataTable
                label={t('Security history')}
                columns={columns(fineLang, t)}
                rows={entries}
                rowKey={entryKey}
                emptyMessage={t('No role change, sign-in or sign-out has been recorded yet.')}
                t={t}
              />
            </Disclosure>
          </div>
        </>
      )}
    </Card>
  );
}
