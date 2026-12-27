// "Support notes": the support cases about this pharmacy and the notes on
// them. Read-only here; a case is changed on the Support page.
//
// The cases are filtered by shop IN THE QUERY and the notes are read per case
// id, both by the page. This component only draws what it is given.
//
// A case links to /support?case=<id> only for a reader who may open Support
// (support.read): offering the link to anyone else is offering a refusal.

import Link from 'next/link';
import { formatNumber } from '@muthoy/utils';
import type { Translate } from '../../i18n/translate';
import { caseCounts } from '../../lib/adminPharmacyPresentation';
import { formatHumanDate, formatHumanDateTime, type Tone } from '../../lib/adminPresentation';
import type { ShopSupportNote } from '../../lib/adminPlatformQueries';
import type { SupportCaseSummary } from '../../lib/adminSupport';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import Icon from '../ui/Icon';
import StatusBadge from '../ui/StatusBadge';
import { PrimaryCell, TableShell } from '../ui/Table';
import Timeline from '../ui/Timeline';

interface ShopSupportCardProps {
  cases: readonly SupportCaseSummary[];
  notes: readonly ShopSupportNote[];
  casesFollowed: number;
  olderNotesWithheld: boolean;
  maySeeSupport: boolean;
  /** support.write: may open a case, so the empty state offers it, pre-filled. */
  mayOpenCase?: boolean;
  /** This pharmacy, for the pre-filled "Open a case" link. */
  shopId?: string;
  fineLang?: string;
  t: Translate;
}

const CASE_TONES: Readonly<Record<string, Tone>> = {
  open: 'attention',
  pending: 'info',
  resolved: 'good',
  closed: 'neutral',
};

function caseStatusWord(status: string, t: Translate): string {
  if (status === 'open') return t('Still open');
  if (status === 'pending') return t('Waiting for a reply');
  if (status === 'resolved') return t('Solved');
  if (status === 'closed') return t('Closed');
  return status;
}

function urgencyWord(priority: string, t: Translate): string {
  if (priority === 'low') return t('Low');
  if (priority === 'normal') return t('Normal');
  if (priority === 'high') return t('High');
  if (priority === 'urgent') return t('Urgent');
  return priority;
}

function CaseTable({ cases, maySeeSupport, t }: Pick<ShopSupportCardProps, 'cases' | 'maySeeSupport' | 't'>) {
  return (
    <TableShell label={t('Support cases')}>
      <thead>
        <tr>
          <th scope="col">{t('Problem')}</th>
          <th scope="col">{t('Status')}</th>
          <th scope="col">{t('Urgency')}</th>
          <th scope="col">{t('Handled by')}</th>
          <th scope="col">{t('Last updated')}</th>
        </tr>
      </thead>
      <tbody>
        {cases.map((entry) => (
          <tr key={entry.id}>
            <th scope="row">
              <PrimaryCell
                title={entry.summary}
                href={maySeeSupport ? '/support?case=' + entry.id : undefined}
                sub={t('Reported {date}', { date: formatHumanDate(entry.openedAt, t) })}
              />
            </th>
            <td>
              <StatusBadge
                label={caseStatusWord(entry.status, t)}
                tone={Object.hasOwn(CASE_TONES, entry.status) ? CASE_TONES[entry.status] : 'neutral'}
              />
            </td>
            <td>
              {entry.priority === 'high' || entry.priority === 'urgent' ? (
                <StatusBadge label={urgencyWord(entry.priority, t)} tone="attention" />
              ) : (
                urgencyWord(entry.priority, t)
              )}
            </td>
            <td>{entry.assignee ?? '—'}</td>
            <td className="admin-nowrap">{formatHumanDate(entry.updatedAt, t)}</td>
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}

export default function ShopSupportCard(props: ShopSupportCardProps) {
  const { cases, notes, casesFollowed, olderNotesWithheld, maySeeSupport, fineLang, t } = props;
  // /support reads `?shop=<uuid>` into its "Open a case" form (UUID-checked there).
  const openCaseHref =
    props.mayOpenCase === true && props.shopId !== undefined
      ? '/support?shop=' + encodeURIComponent(props.shopId) + '#open-case'
      : null;
  const counts = caseCounts(cases);

  return (
    <Card
      id="shop-support"
      title={t('Support notes')}
      description={
        cases.length === 0
          ? t('No problem has been reported for this pharmacy.')
          : t('{open} open of {total}. Cases are changed on the Support page.', {
              open: formatNumber(counts.open),
              total: formatNumber(counts.total),
            })
      }
      icon="life-buoy"
      action={
        maySeeSupport ? (
          <Link href="/support" className="admin-link">
            {t('Open Support')}
            <Icon name="arrow-right" size={16} />
          </Link>
        ) : null
      }
    >
      {cases.length === 0 ? (
        <EmptyState
          illustration="clear"
          message={t('No problem has been reported for this pharmacy.')}
          action={
            openCaseHref === null ? undefined : (
              <Link href={openCaseHref} className="admin-button" data-variant="secondary">
                <Icon name="plus" size={18} />
                {t('Open a case')}
              </Link>
            )
          }
        />
      ) : (
        <div className="admin-group">
          <CaseTable cases={cases} maySeeSupport={maySeeSupport} t={t} />

          {/* The notes themselves (Gate 5 finding 16): what somebody actually
              wrote down about this pharmacy. */}
          <h3 className="text-base font-semibold">{t('Notes on those cases')}</h3>
          {notes.length === 0 ? (
            <EmptyState illustration="none" message={t('No note has been written on these cases yet.')} />
          ) : (
            <Timeline
              label={t('Notes on those cases')}
              items={notes.map((note) => ({
                id: note.id,
                title: note.body,
                time: formatHumanDateTime(note.createdAt, t),
                body: note.author + ' · ' + note.caseSummary,
                icon: 'message' as const,
              }))}
            />
          )}
          {casesFollowed < cases.length ? (
            <p className="text-small text-midGray">
              {t('Notes are shown for the {shown} most recently updated cases of {total}. The rest are on the Support page.', {
                shown: formatNumber(casesFollowed),
                total: formatNumber(cases.length),
              })}
            </p>
          ) : null}
          {/* ROUND 14 FINDING 12: NOTES inside a case this view followed. */}
          {olderNotesWithheld ? (
            <p role="status" className="text-small text-midGray">
              {t('A case here has older notes that are not shown. The full history is on the Support page.')}
            </p>
          ) : null}
        </div>
      )}
      <Disclosure summary={t('What counts here?')} variant="plain">
        <p lang={fineLang}>
          Read-only here. Cases are opened and annotated on the Support page, where every transition
          is audited. Only this pharmacy&apos;s cases are read, and notes are read through those cases
          only.
        </p>
      </Disclosure>
    </Card>
  );
}
