// One open support case (redesign 2026-12-14), drawn as three cards: the case
// itself (what, who, the pharmacy's plan), what happened to it (its history
// from the activity log), and the notes. Look only: the page loads every value
// and decides `canWrite`; this file decides nothing about access.

import Link from 'next/link';
import type { AdminAuditEntry } from '../../lib/adminAudit';
import { auditActionWord, auditOutcomeTone, auditOutcomeWord } from '../../lib/adminAuditPresentation';
import type { SupportCaseContext } from '../../lib/adminPlatformQueries';
import { formatHumanDate, formatHumanDateTime, formatRelativeTime } from '../../lib/adminPresentation';
import type { SupportCaseDetail as CaseDetail } from '../../lib/adminSupport';
import {
  supportCategoryWord,
  supportPriorityTone,
  supportPriorityWord,
  supportStatusTone,
  supportStatusWord,
} from '../../lib/adminSupportPresentation';
import type { Translate } from '../../i18n/translate';
import AuditSourceNotice from '../AuditSourceNotice';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import Icon from '../ui/Icon';
import KeyValueList from '../ui/KeyValueList';
import PlanBadge from '../ui/PlanBadge';
import StatusBadge from '../ui/StatusBadge';
import Timeline from '../ui/Timeline';
import { caseShopName } from './SupportCaseList';
import { AddNoteForm, UpdateCaseForm } from './SupportCaseForms';

interface SupportCaseDetailProps {
  detail: CaseDetail;
  context: SupportCaseContext | null;
  history: { entries: readonly AdminAuditEntry[]; unavailable: string | null };
  canWrite: boolean;
  noteRequestId: string;
  listHref: string;
  now: Date;
  fineLang: 'en' | undefined;
  t: Translate;
}

function billingWord(context: SupportCaseContext | null, t: Translate): string {
  if (context === null) return t('Could not be read');
  return context.hasBillingAccount ? t('Linked') : t('None yet');
}

function CaseCard({ detail, context, canWrite, listHref, fineLang, t }: SupportCaseDetailProps) {
  const entry = detail.case;
  const category = supportCategoryWord(entry.category, t);
  const ageText = entry.ageDays === 1 ? t('1 day old') : t('{count} days old', { count: entry.ageDays });

  return (
    <Card
      id="case-detail"
      icon="life-buoy"
      tone="info"
      title={caseShopName(entry, t)}
      description={t('Opened by {name} on {date} · {age}', {
        name: entry.openedBy,
        date: formatHumanDate(entry.openedAt, t),
        age: ageText,
      })}
      action={
        <Link href={listHref} className="admin-link">
          <Icon name="chevron-left" size={16} />
          {t('Back to the list')}
        </Link>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge label={supportStatusWord(entry.status, t).text} tone={supportStatusTone(entry.status)} />
        <StatusBadge label={supportPriorityWord(entry.priority, t).text} tone={supportPriorityTone(entry.priority)} />
        <span className="admin-badge" data-tone="neutral">
          <Icon name="list" size={14} />
          <span lang={category.isKnown ? undefined : fineLang}>{category.text}</span>
        </span>
      </div>
      <p className="mt-4 whitespace-pre-wrap text-richBlack">{entry.summary}</p>

      <div className="mt-5">
        <KeyValueList
          items={[
            {
              id: 'plan',
              label: t('Plan'),
              value: context === null ? t('Could not be read') : <PlanBadge tier={context.plan} t={t} />,
            },
            {
              id: 'commercial',
              label: t('Commercial status'),
              value:
                context === null ? t('Could not be read') : <StatusBadge status={context.commercialStatus} t={t} />,
            },
            { id: 'billing', label: t('Billing account'), value: billingWord(context, t) },
            { id: 'assignee', label: t('Looked after by'), value: entry.assignee ?? t('Nobody yet') },
          ]}
        />
      </div>
      <p className="mt-4">
        <Link href={'/shops/' + entry.shopId} className="admin-link">
          {t('Open this pharmacy')}
          <Icon name="arrow-right" size={16} />
        </Link>
      </p>

      <div className="mt-6 border-t border-black/10 pt-5">
        <h3 className="text-base font-semibold text-richBlack">{t('Change this case')}</h3>
        {canWrite ? (
          <div className="mt-3">
            <UpdateCaseForm
              caseId={entry.id}
              status={entry.status}
              priority={entry.priority}
              assignee={entry.assignee}
              summary={entry.summary}
              t={t}
            />
          </div>
        ) : (
          <Callout tone="info" title={t('You can read cases, but not change them.')}>
            <Disclosure summary={t('Technical details')} variant="plain">
              <p lang={fineLang}>Read-only: this role does not hold support.write.</p>
            </Disclosure>
          </Callout>
        )}
      </div>
    </Card>
  );
}

function HistoryCard({ history, now, fineLang, t }: SupportCaseDetailProps) {
  return (
    <Card icon="clock" title={t('Case history')} description={t('Every change to this case, newest first.')}>
      <AuditSourceNotice unavailable={history.unavailable} t={t} />
      {history.entries.length === 0 ? (
        <EmptyState illustration="none" message={t('No change to this case has been recorded.')} />
      ) : (
        <Timeline
          label={t('Case history')}
          items={history.entries.map((item, index) => {
            const action = auditActionWord(item.action, t);
            return {
              id: item.at + item.action + String(index),
              title: (
                <>
                  {action.text} · <StatusBadge label={auditOutcomeWord(item.outcome, t).text} tone={auditOutcomeTone(item.outcome)} />
                </>
              ),
              time: formatRelativeTime(item.at, now, t) + ' · ' + formatHumanDateTime(item.at, t),
              body: (
                <>
                  {t('By {name}', { name: item.actor })}
                  {action.isKnown ? null : (
                    <span lang={fineLang} className="admin-cell-sub">
                      {item.action}
                    </span>
                  )}
                </>
              ),
              tone: auditOutcomeTone(item.outcome),
            };
          })}
        />
      )}
    </Card>
  );
}

function NotesCard({ detail, canWrite, noteRequestId, fineLang, t }: SupportCaseDetailProps) {
  return (
    <Card
      icon="message"
      title={t('Notes ({count})', { count: detail.notes.length })}
      description={t('Notes are kept for good: nobody can change or delete one.')}
    >
      {detail.olderNotesWithheld ? (
        <Callout tone="attention" title={t('Older notes are not shown.')}>
          {t('This case has more notes than fit on this page. The oldest ones are left out.')}
        </Callout>
      ) : null}
      {detail.notes.length === 0 ? (
        <EmptyState illustration="none" message={t('No note has been written on this case.')} />
      ) : (
        <ol className="grid gap-3">
          {detail.notes.map((note) => (
            <li key={note.id} className="rounded-xl border border-black/10 bg-offWhite p-4">
              <p className="text-small text-midGray">
                {note.author} · {formatHumanDateTime(note.createdAt, t)}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-richBlack">{note.body}</p>
            </li>
          ))}
        </ol>
      )}
      <Disclosure summary={t('Technical details')} variant="plain">
        <p lang={fineLang}>
          Notes ({detail.notes.length}) · append-only. A note cannot be edited or deleted. That is enforced by
          the table’s privileges — it grants insert and nothing else — not by this page omitting a button.
        </p>
      </Disclosure>
      {canWrite ? (
        <div className="mt-4 border-t border-black/10 pt-4">
          <AddNoteForm caseId={detail.case.id} requestId={noteRequestId} t={t} />
        </div>
      ) : null}
    </Card>
  );
}

export default function SupportCaseDetail(props: SupportCaseDetailProps) {
  return (
    <>
      <CaseCard {...props} />
      <div className="admin-columns" data-split="1-1">
        <HistoryCard {...props} />
        <NotesCard {...props} />
      </div>
    </>
  );
}
