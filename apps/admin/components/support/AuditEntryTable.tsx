// The activity log's table (app/audit, redesign 2026-12-14): one row per
// recorded admin action, in plain words — when (relative, with the exact time
// under it, both from the page's single clock), who, what happened, and how
// it ended as a badge. The stored values (action name, target, the redacted
// context) are kept word for word inside each row's "Technical details".

import type { Translate } from '../../i18n/translate';
import type { AdminAuditEntry } from '../../lib/adminAudit';
import { auditActionWord, auditOutcomeTone, auditOutcomeWord } from '../../lib/adminAuditPresentation';
import { formatAuditMeta } from '../../lib/adminAuditViews';
import { formatHumanDateTime, formatRelativeTime, roleLabel } from '../../lib/adminPresentation';
import Disclosure from '../ui/Disclosure';
import StatusBadge from '../ui/StatusBadge';
import { TableShell } from '../ui/Table';

interface AuditEntryTableProps {
  entries: readonly AdminAuditEntry[];
  now: Date;
  fineLang: 'en' | undefined;
  t: Translate;
}

export default function AuditEntryTable({ entries, now, fineLang, t }: AuditEntryTableProps) {
  return (
    <TableShell label={t('Recorded actions')}>
      <thead>
        <tr>
          <th scope="col">{t('When')}</th>
          <th scope="col">{t('Who')}</th>
          <th scope="col">{t('What happened')}</th>
          <th scope="col">{t('Result')}</th>
          <th scope="col">{t('Details')}</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry, index) => {
          const action = auditActionWord(entry.action, t);
          const outcome = auditOutcomeWord(entry.outcome, t);
          return (
            <tr key={entry.at + entry.actor + entry.action + String(index)}>
              <td className="admin-nowrap">
                <span className="admin-cell-primary">{formatRelativeTime(entry.at, now, t)}</span>
                <span className="admin-cell-sub">{formatHumanDateTime(entry.at, t)}</span>
              </td>
              <th scope="row">
                <span className="admin-cell-primary">{entry.actor}</span>
                <span className="admin-cell-sub">
                  {entry.role === null ? null : t(roleLabel(entry.role)) + ' · '}
                  {entry.actorVerified ? t('Signed in') : t('Name typed, not checked')}
                </span>
              </th>
              <td>
                <span className="admin-cell-primary">{action.text}</span>
                {entry.target === null ? null : (
                  <span className="admin-cell-sub" lang={fineLang}>
                    {entry.target}
                  </span>
                )}
              </td>
              <td>
                <StatusBadge label={outcome.text} tone={auditOutcomeTone(entry.outcome)} />
              </td>
              <td>
                <Disclosure summary={t('Technical details')} variant="plain">
                  <p lang={fineLang}>action: {entry.action}</p>
                  <p lang={fineLang}>
                    actor: {entry.actorVerified ? 'verified session' : 'claimed, unverified'}
                  </p>
                  <p lang={fineLang}>outcome: {entry.outcome}</p>
                  <p lang={fineLang}>detail: {formatAuditMeta(entry)}</p>
                </Disclosure>
              </td>
            </tr>
          );
        })}
      </tbody>
    </TableShell>
  );
}
