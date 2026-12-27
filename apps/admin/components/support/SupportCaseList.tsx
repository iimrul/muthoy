// The list of support cases (redesign 2026-12-14): one row per case, the
// pharmacy first, the status and priority as badges (an icon and a word, never
// colour alone), and who/when in plain words from the page's single clock.
// Each row opens the case on the same page, keeping the list's filters.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import { formatHumanDate, formatRelativeTime } from '../../lib/adminPresentation';
import type { SupportCaseSummary } from '../../lib/adminSupport';
import {
  supportCaseHref,
  supportCategoryWord,
  supportPriorityTone,
  supportPriorityWord,
  supportStatusTone,
  supportStatusWord,
} from '../../lib/adminSupportPresentation';
import StatusBadge from '../ui/StatusBadge';
import { TableShell } from '../ui/Table';

interface SupportCaseListProps {
  cases: readonly SupportCaseSummary[];
  filters: { status: string; search: string };
  /** The case open below, highlighted in the list. */
  selectedId: string | null;
  now: Date;
  /** `lang` for words this page could not translate (unknown stored keys). */
  fineLang: 'en' | undefined;
  t: Translate;
}

/** A case whose shop was soft-deleted is still a case: its short id is shown. */
export function caseShopName(entry: { shopName: string | null; shopId: string }, t: Translate): string {
  return entry.shopName ?? t('Pharmacy {id}', { id: entry.shopId.slice(0, 8) });
}

export default function SupportCaseList({ cases, filters, selectedId, now, fineLang, t }: SupportCaseListProps) {
  return (
    <TableShell label={t('Support cases')}>
      <caption className="sr-only">{t('Support cases, most recently updated first.')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('Pharmacy')}</th>
          <th scope="col">{t('Status')}</th>
          <th scope="col">{t('Priority')}</th>
          <th scope="col">{t('Looked after by')}</th>
          <th scope="col">{t('Last change')}</th>
        </tr>
      </thead>
      <tbody>
        {cases.map((entry) => {
          const status = supportStatusWord(entry.status, t);
          const priority = supportPriorityWord(entry.priority, t);
          const category = supportCategoryWord(entry.category, t);
          const isSelected = entry.id === selectedId;
          return (
            <tr key={entry.id} aria-current={isSelected ? 'true' : undefined}>
              <th scope="row">
                <span className="admin-cell-primary">
                  <Link href={supportCaseHref(filters, entry.id)} className="admin-link">
                    {caseShopName(entry, t)}
                  </Link>
                </span>
                <span className="admin-cell-sub">
                  <span lang={category.isKnown ? undefined : fineLang}>{category.text}</span>
                  {' · '}
                  {t('Opened {date}', { date: formatHumanDate(entry.openedAt, t) })}
                </span>
              </th>
              <td>
                <StatusBadge label={status.text} tone={supportStatusTone(entry.status)} />
              </td>
              <td>
                <StatusBadge
                  label={priority.text}
                  tone={supportPriorityTone(entry.priority)}
                  icon={entry.priority === 'urgent' ? 'alert' : undefined}
                />
              </td>
              <td>{entry.assignee ?? t('Nobody yet')}</td>
              <td className="admin-nowrap">{formatRelativeTime(entry.updatedAt, now, t)}</td>
            </tr>
          );
        })}
      </tbody>
    </TableShell>
  );
}
