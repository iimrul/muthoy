// "About this pharmacy" and "Plan and billing": the facts of one pharmacy in
// two calm cards instead of one fourteen-row box. A row with nothing to say
// (no closing date, no limit reason) is left out rather than shown as a dash.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import { daysUntil, planEndState, shopLimitReason } from '../../lib/adminPharmacyPresentation';
import {
  formatHumanDate,
  formatHumanDateTime,
  formatRelativeTime,
  humanizeKey,
} from '../../lib/adminPresentation';
import type { ShopDetailView } from '../../lib/adminViews';
import { formatPhone } from '../../lib/platformStats';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import Icon from '../ui/Icon';
import KeyValueList, { type KeyValueItem } from '../ui/KeyValueList';
import PlanBadge from '../ui/PlanBadge';
import StatusBadge from '../ui/StatusBadge';
import ShopAccessBadge from './ShopAccessBadge';

interface ShopProfileCardsProps {
  detail: ShopDetailView;
  /** Whether the reader may open /accounts/<id>. */
  mayOpenAccount: boolean;
  nowMs: number;
  /** `lang` for English fine print: 'en' on a Bengali page. */
  fineLang?: string;
  t: Translate;
}

function limitReasonText(reason: string | null, t: Translate, fineLang?: string) {
  const kind = shopLimitReason(reason);
  if (kind === 'shop_limit') return t('This owner has more pharmacies than the plan allows.');
  if (kind === 'staff_limit') return t('This pharmacy has more staff than the plan allows.');
  return <span lang={fineLang}>{humanizeKey(reason ?? '')}</span>;
}

/**
 * The owner's name, as a link to the owner's page when there is one to open.
 *
 * 2026-12-15, founder: one owner's pharmacies belong together. The owner page
 * (/accounts/<id>) lists every pharmacy of this pharmacy's owner account, so
 * the name leads there. A null name means the row could not be read or does
 * not exist; either way there is no name to show, which is not the same as
 * "no owner", so the link then reads "See this owner".
 */
function ownerValue({ detail, mayOpenAccount, t }: ShopProfileCardsProps) {
  if (detail.accountId === null || !mayOpenAccount) {
    return detail.ownerName ?? t('Not available right now');
  }
  // A blank name would leave the link with no words to read out.
  const hasName = (detail.ownerName ?? '').trim() !== '';
  return (
    <Link href={`/accounts/${detail.accountId}`} className="admin-link">
      {hasName ? detail.ownerName : t('See this owner')}
      <Icon name="arrow-right" size={16} />
    </Link>
  );
}

function aboutItems(props: ShopProfileCardsProps): KeyValueItem[] {
  const { detail, nowMs, t } = props;
  const { shop } = detail;
  const items: KeyValueItem[] = [
    { id: 'phone', label: t('Phone'), value: formatPhone(shop.phone) },
    { id: 'owner', label: t('Owner'), value: ownerValue(props) },
    {
      id: 'owner-phone',
      label: t('Owner phone'),
      value: detail.ownerPhone === null ? t('Not available right now') : formatPhone(detail.ownerPhone),
    },
    { id: 'joined', label: t('Joined'), value: formatHumanDate(shop.createdAt, t) },
    {
      // "Last synced change", not "last seen": the schema keeps the CLIENT's
      // timestamp for last-write-wins and has no updated_at trigger, so this
      // is the last change that SYNCED.
      id: 'synced',
      label: t('Last synced change'),
      value:
        detail.lastSyncedChangeAt === null
          ? '—'
          : formatRelativeTime(detail.lastSyncedChangeAt, new Date(nowMs), t) +
            ' (' +
            formatHumanDateTime(detail.lastSyncedChangeAt, t) +
            ')',
    },
  ];
  if (shop.archivedAt !== null) {
    items.push({ id: 'archived', label: t('Closed on'), value: formatHumanDate(shop.archivedAt, t) });
  }
  return items;
}

function planItems(props: ShopProfileCardsProps): KeyValueItem[] {
  const { detail, nowMs, t, fineLang } = props;
  const days = daysUntil(detail.accessEndsAt, nowMs);
  const state = planEndState(days);
  const items: KeyValueItem[] = [
    { id: 'plan', label: t('Plan'), value: <PlanBadge tier={detail.tier} t={t} /> },
    { id: 'plan-status', label: t('Plan status'), value: <StatusBadge status={detail.entitlementStatus} t={t} /> },
    {
      id: 'works-until',
      label: t('Plan works until'),
      value:
        state === 'ended' || state === 'today' || state === 'soon' ? (
          <StatusBadge
            label={formatHumanDate(detail.accessEndsAt, t)}
            tone={state === 'ended' ? 'problem' : 'attention'}
            icon="calendar"
          />
        ) : (
          formatHumanDate(detail.accessEndsAt, t)
        ),
    },
    { id: 'access', label: t('Shop access'), value: <ShopAccessBadge status={detail.shop.commercialStatus} t={t} /> },
  ];
  if (shopLimitReason(detail.shop.commercialReason) !== 'none') {
    items.push({
      id: 'reason',
      label: t('Why it is limited'),
      value: limitReasonText(detail.shop.commercialReason, t, fineLang),
      wide: true,
    });
  }
  return items;
}

export default function ShopProfileCards(props: ShopProfileCardsProps) {
  const { detail, mayOpenAccount, t, fineLang } = props;

  return (
    <div className="admin-columns" data-split="1-1">
      <Card title={t('About this pharmacy')} icon="store">
        <KeyValueList items={aboutItems(props)} columns={1} />
      </Card>

      <Card
        title={t('Plan and billing')}
        icon="subscriptions"
        action={
          // 2026-12-15: the owner's page, in the words every other link to it uses.
          detail.accountId !== null && mayOpenAccount ? (
            <Link href={`/accounts/${detail.accountId}`} className="admin-link">
              {t('Open the owner’s page')}
              <Icon name="arrow-right" size={16} />
            </Link>
          ) : null
        }
      >
        <KeyValueList items={planItems(props)} columns={1} />
        {detail.accountId === null ? (
          <Callout tone="attention" title={t('No owner account yet')}>
            {t('This pharmacy is not linked to an owner account yet.')}
          </Callout>
        ) : null}
        <Disclosure summary={t('What counts here?')} variant="plain">
          <p lang={fineLang}>
            Plan and plan status are the entitlement the server verified for this pharmacy&apos;s
            billing account (Entitlement status, which the device honours). &quot;Plan works
            until&quot; is the trial end while trialing; otherwise it is the end of the grace period,
            7 days after the paid-through date, falling back to the paid-through date. Shop access is
            the pharmacy&apos;s commercial status.
          </p>
        </Disclosure>
      </Card>
    </div>
  );
}
