// One pharmacy's own log, the second half of the activity log page (app/audit,
// redesign 2026-12-14). Look only: the page decides, BEFORE any read, whether
// this view may be read at all (`shop_audit.read`, a valid id), and hands this
// card the finished state. Every sentence the old page printed is still here;
// the long ones moved under "Technical details".

import type { ReactNode } from 'react';
import type { Translate } from '../../i18n/translate';
import { shopActionText } from '../../lib/adminAuditPresentation';
import type { ShopAuditPage } from '../../lib/adminPlatformQueries';
import { formatHumanDateTime, formatRelativeTime } from '../../lib/adminPresentation';
import ErrorNotice from '../ErrorNotice';
import { Pager } from '../PageParts';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import Icon from '../ui/Icon';
import { TableShell } from '../ui/Table';

export type ShopAuditView =
  | { state: 'absent' }
  | { state: 'forbidden' }
  | { state: 'invalid' }
  | { state: 'failed'; message: string }
  | { state: 'ok'; page: ShopAuditPage; shopId: string };

interface ShopAuditCardProps {
  view: ShopAuditView;
  /** The id as typed, to keep it in the box after a refusal. */
  shopParam: string;
  pagerParams: Readonly<Record<string, string>>;
  now: Date;
  fineLang: 'en' | undefined;
  t: Translate;
}

function ShopRows({ page, now, fineLang, t }: { page: ShopAuditPage; now: Date; fineLang: 'en' | undefined; t: Translate }) {
  return (
    <TableShell label={t('This pharmacy’s log')}>
      <thead>
        <tr>
          <th scope="col">{t('When')}</th>
          <th scope="col">{t('What happened')}</th>
          <th scope="col">{t('About')}</th>
          <th scope="col">{t('Done by')}</th>
        </tr>
      </thead>
      <tbody>
        {page.rows.map((row) => (
          <tr key={row.id}>
            <td className="admin-nowrap">
              <span className="admin-cell-primary">{formatRelativeTime(row.createdAt, now, t)}</span>
              <span className="admin-cell-sub">{formatHumanDateTime(row.createdAt, t)}</span>
            </td>
            <th scope="row">
              <span className="admin-cell-primary" lang={fineLang}>
                {shopActionText(row.action)}
              </span>
              <span className="admin-cell-sub" lang={fineLang}>
                {row.action}
              </span>
            </th>
            <td lang={fineLang}>{row.target ?? '—'}</td>
            <td className="admin-nowrap" lang={fineLang}>
              {row.actorId.slice(0, 8)}
            </td>
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}

function body({ view, now, fineLang, t, pagerParams }: ShopAuditCardProps): ReactNode {
  switch (view.state) {
    case 'absent':
      return (
        <EmptyState
          illustration="search"
          message={t('Enter a pharmacy id above to see its log.')}
        >
          <Disclosure summary={t('Technical details')} variant="plain">
            <p lang={fineLang}>
              No pharmacy is selected. Enter a pharmacy id, or reach this view from that pharmacy&apos;s page.
            </p>
          </Disclosure>
        </EmptyState>
      );
    case 'forbidden':
      return (
        <EmptyState illustration="locked" message={t('Your role cannot open a pharmacy’s own log, so nothing was read.')}>
          <Disclosure summary={t('Technical details')} variant="plain">
            <p lang={fineLang}>
              This account does not hold the per-shop audit permission, so no pharmacy&apos;s log was read. Volume
              5 scopes that view to support and debugging use.
            </p>
          </Disclosure>
        </EmptyState>
      );
    case 'invalid':
      return (
        <Callout tone="problem" role="alert" title={t('That is not a valid pharmacy id, so nothing was queried.')}>
          {t('Check the id and try again.')}
        </Callout>
      );
    case 'failed':
      return <ErrorNotice message={view.message} t={t} />;
    case 'ok':
      if (view.page.rows.length === 0) {
        return view.page.meta.isPastEnd ? (
          <EmptyState
            illustration="search"
            message={t('That page is past the end of this pharmacy’s log, which holds {count} entries.', {
              count: view.page.meta.total,
            })}
          />
        ) : (
          <EmptyState
            illustration="clear"
            message={t('This pharmacy has no audit entries. A fresh shop has none, and no demo data ships.')}
          />
        );
      }
      return (
        <>
          <ShopRows page={view.page} now={now} fineLang={fineLang} t={t} />
          <Pager meta={view.page.meta} params={pagerParams} noun={t('pharmacy entries')} t={t} />
        </>
      );
  }
}

export default function ShopAuditCard(props: ShopAuditCardProps) {
  const { view, shopParam, fineLang, t } = props;
  const hasRows = view.state === 'ok' && view.page.rows.length > 0;

  return (
    <Card
      id="shop-audit"
      icon="store"
      tone="info"
      title={t('One pharmacy’s own log')}
      description={t('What happened inside one pharmacy’s app. For support only, and it can only be read.')}
      flush={hasRows}
    >
      <div className={hasRows ? 'grid gap-4 px-5 pb-4 sm:px-6' : 'grid gap-4'}>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="admin-field min-w-0 flex-1 sm:max-w-md">
            <span>{t('Pharmacy id')}</span>
            <input
              type="text"
              name="shop"
              defaultValue={shopParam}
              placeholder="7b000000-0000-4000-8000-000000000001"
              maxLength={36}
              className="font-mono"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <button type="submit" className="admin-button" data-variant="primary">
            <Icon name="search" size={18} />
            {t('Show log')}
          </button>
        </form>
        <Callout tone="info" title={t('Refunds are left out of this log.')}>
          <Disclosure summary={t('Technical details')} variant="plain">
            {/*
              * ROUND 1B FINDING 2. Stated as policy rather than as a count: a
              * number here would itself disclose how many refunds the pharmacy
              * made, which is the figure the suppression exists to protect.
              */}
            <p lang={fineLang}>
              Refund entries are not shown. This panel publishes each pharmacy&apos;s gross sales, so naming a
              refunded sale here would disclose the refund amount that this panel&apos;s refund-adjusted totals
              are withheld to protect.
            </p>
            <p lang={fineLang}>
              Read-only: every privilege on that table is revoked from the panel&apos;s role and SELECT alone is
              granted back, so this view could not edit or delete a row even if it tried. Scoped to one pharmacy
              at a time, never all of them.
            </p>
          </Disclosure>
        </Callout>
      </div>
      {body(props)}
    </Card>
  );
}
