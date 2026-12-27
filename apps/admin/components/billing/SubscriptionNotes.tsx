// The two blocks under the /subscriptions table: why nothing here can change a
// subscription (gate E10), and the change history from the durable audit log.
// Look only: the history rows and their filter come from the page.

import AuditSourceNotice from '../AuditSourceNotice';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import StatusBadge from '../ui/StatusBadge';
import { PrimaryCell, TableShell } from '../ui/Table';
import type { Translate } from '../../i18n/translate';
import type { AdminAuditEntry } from '../../lib/adminAudit';
import { auditActionWord } from '../../lib/adminAuditPresentation';
import { auditOutcomeBadge } from '../../lib/adminBillingPresentation';
import { formatHumanDateTime, humanizeKey } from '../../lib/adminPresentation';
import { LIFECYCLE_OVERRIDE_UNAVAILABLE } from '../../lib/adminSubscriptionViews';
import { EMPTY_VALUE } from '../../lib/adminViews';

/** `lang` for English fine print on a Bengali page. */
type FineLang = 'en' | undefined;

export function LifecycleNotice({ fineLang, t }: { fineLang: FineLang; t: Translate }) {
  return (
    <section aria-labelledby="lifecycle-overrides">
      <Callout
        tone="info"
        icon="lock"
        title={<span id="lifecycle-overrides">{t('Lifecycle overrides are unavailable')}</span>}
      >
        <p>{t('Nothing on this page changes a trial, a status or a payment. It only shows them.')}</p>
        <p className="mt-1">
          {t('To give a pharmacy Pro or Ultra for some days, open its account page and use the plan grant.')}
        </p>
        <div className="mt-2">
          <Disclosure summary={t('Technical details')} variant="plain">
            <span lang={fineLang}>{LIFECYCLE_OVERRIDE_UNAVAILABLE}</span>
          </Disclosure>
        </div>
      </Callout>
    </section>
  );
}

/**
 * The change history. Actions read in the activity log's plain words; a stored
 * key never reaches the primary line. The key and its target id are English
 * fine print inside "Technical details", so `fineLang` is no longer needed
 * here and stays optional for the caller.
 */
export function ChangeHistory({
  entries,
  unavailable,
  t,
}: {
  entries: readonly AdminAuditEntry[];
  unavailable: string | null;
  fineLang?: FineLang;
  t: Translate;
}) {
  return (
    <Card
      id="change-history"
      title={t('Change history')}
      description={t('Subscription, payment and account actions, newest first.')}
      icon="audit"
      flush={entries.length > 0}
    >
      <AuditSourceNotice unavailable={unavailable} t={t} />
      {entries.length === 0 ? (
        <EmptyState
          illustration="clear"
          message={t('No subscription, payment or account action has been recorded yet.')}
        />
      ) : (
        <TableShell label={t('Change history')}>
          <thead>
            <tr>
              <th scope="col">{t('When')}</th>
              <th scope="col">{t('Who')}</th>
              <th scope="col">{t('What')}</th>
              <th scope="col">{t('Result')}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const badge = auditOutcomeBadge(entry.outcome);
              return (
                <tr key={entry.at + entry.actor + entry.action}>
                  <th scope="row" className="admin-nowrap font-normal">
                    {formatHumanDateTime(entry.at, t)}
                  </th>
                  <td>
                    <PrimaryCell title={entry.actor} />
                  </td>
                  <td>
                    {/* The activity log's own plain names (2026-12-14), so an
                        action reads the same here and on /audit; the stored
                        key and the target id stay one click away. */}
                    <span className="admin-cell-primary font-normal">
                      {auditActionWord(entry.action, t).text}
                    </span>
                    <Disclosure summary={t('Technical details')} variant="plain">
                      <span lang="en" className="admin-cell-sub">
                        {entry.action} · {entry.target ?? EMPTY_VALUE}
                      </span>
                    </Disclosure>
                  </td>
                  <td>
                    {badge === null ? (
                      <StatusBadge label={humanizeKey(entry.outcome)} />
                    ) : (
                      <StatusBadge label={t(badge.word)} tone={badge.tone} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      )}
    </Card>
  );
}
