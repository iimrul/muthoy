// W4-07 — pure shaping for the management pages.
//
// Same split platformStats.ts/queries.ts already established in this app: the
// row types, the joins and the labels live here, framework-free and unit
// tested; lib/adminQueries.ts does the reading. Nothing here imports Next,
// React or Supabase, so nothing here can reach the service-role key.
//
// LABELS, deliberately: the ledger's interim safety boundary 1 binds this
// batch — the dashboard reports GROSS sales and must not be described as net
// revenue anywhere. So the figures below are "billed amount" and "order
// amount", never revenue, MRR or net. lib/adminLabels.test.ts enforces that
// mechanically rather than trusting anyone to remember it.

import { ZERO_PAISA, addPaisa, asPaisa, type Paisa } from '@muthoy/types';

const EMPTY_VALUE = '—';

/**
 * The commercial statuses a shop row may hold, from the schema's own CHECK.
 *
 * ROUND 13 FINDING 8. The pharmacies and reports filters offered `suspended`,
 * which `commercial_status` has NEVER allowed —
 * `check (commercial_status in ('active','read_only'))` — so choosing it
 * queried a value no row can hold and returned nothing, while `read_only`, the
 * status that actually restricts a pharmacy, was not offered at all. A filter
 * that cannot select the restricted rows is worse than no filter: it reads as
 * "there are none".
 *
 * Declared ONCE here and consumed by both pages, so the two cannot drift from
 * each other or from the column again.
 */
export const COMMERCIAL_STATUSES = Object.freeze(['active', 'read_only'] as const);

/**
 * The subscription statuses `billing_subscriptions.status` allows.
 *
 * Same CHECK-constraint source: `('active','past_due','grace','canceled','expired')`.
 * The reports page offered two of them and invented a third.
 */
export const SUBSCRIPTION_STATUSES = Object.freeze([
  'active',
  'past_due',
  'grace',
  'canceled',
  'expired',
] as const);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Every drill-down route parameter goes through this before it reaches a query.
 * A route param is client input: it decides WHICH shop or account a
 * service-role read returns, so a malformed one must stop at the page rather
 * than becoming a filter.
 */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export type EntitlementTier = 'free' | 'pro' | 'ultra';
export type EntitlementStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'grace'
  | 'canceled'
  | 'expired';

export interface EntitlementRow {
  billingAccountId: string;
  tier: string;
  status: string;
  trialEndsAt: string | null;
  paidThrough: string | null;
  graceEndsAt: string | null;
  verifiedAt: string;
}

/**
 * One account's entitlement AS THE SERVER DECIDES IT — not as the snapshot
 * claims it.
 *
 * E11 / Decision 5. `effectiveTier` is `b4_effective_tier`'s own answer,
 * fetched by RPC for the same instant the rest of the page is built for. That
 * function requires the snapshot to AGREE with the `billing_subscriptions`
 * row behind it (`b4_entitlement_claim_backed`), so an unbacked claim answers
 * `'free'` here however confident the snapshot's own columns look.
 *
 * `status` is carried alongside because the tier alone cannot say WHY an
 * account is entitled: `b4_effective_tier` answers `'ultra'` both for a live
 * trial and for a paid Ultra plan. The snapshot's status label separates them,
 * and it is a label, not a judgement — no date is compared against it.
 *
 * THERE IS NO TIMESTAMP IN THIS TYPE, deliberately. Every date the decision
 * depends on was already consumed by the server. A consumer that wanted to
 * re-derive the verdict would have nothing here to do it with, which is the
 * point: the status/date rule had SIX copies before migration 37 and the
 * seventh was in this app.
 */
export interface EntitlementVerdictRow {
  billingAccountId: string;
  /** The snapshot's own status label, carried verbatim. */
  status: string;
  /** `b4_effective_tier(billing_account_id, now)`: 'free' | 'pro' | 'ultra'. */
  effectiveTier: string;
}

export interface AccountRow {
  id: string;
  principalOwnerUserId: string;
  primaryShopId: string;
  launchTrialGrantedAt: string | null;
  createdAt: string;
}

export interface ShopRow {
  id: string;
  name: string;
  phone: string;
  createdAt: string;
  plan: string;
  commercialStatus: string;
  commercialReason: string | null;
  archivedAt: string | null;
  billingAccountId: string | null;
}

export interface MembershipRow {
  id: string;
  billingAccountId: string;
  shopId: string;
  principalUserId: string;
  role: string;
  isActive: boolean;
  createdAt: string;
}

export interface SubscriptionRow {
  id: string;
  billingAccountId: string;
  tier: string;
  billingCycle: string;
  status: string;
  startsAt: string;
  paidThrough: string;
  graceEndsAt: string | null;
  canceledAt: string | null;
  provider: string;
  createdAt: string;
}

export interface PaymentOrderRow {
  id: string;
  billingAccountId: string;
  tier: string;
  billingCycle: string;
  amountPaisa: Paisa;
  status: string;
  provider: string;
  failureCode: string | null;
  expiresAt: string;
  verifiedAt: string | null;
  createdAt: string;
}

export interface ProviderEventRow {
  id: string;
  paymentOrderId: string | null;
  processingStatus: string;
  errorCode: string | null;
  receivedAt: string;
}

export interface OfferingRow {
  tier: string;
  billingCycle: string;
  amountPaisa: Paisa;
  isActive: boolean;
}

// ---------------------------------------------------------------- joins

/** One of an owner's pharmacies, as the owner pages name it. */
export interface OwnerPharmacy {
  id: string;
  name: string;
  /**
   * When the pharmacy was closed (`shops.archived_at`), or null while it is
   * open. From the shop rows already read: no query of its own.
   */
  archivedAt: string | null;
}

export interface AccountSummary {
  id: string;
  primaryShopId: string;
  primaryShopName: string;
  /**
   * 2026-12-15 (founder: one owner's pharmacies belong together, not one row
   * per shop). Every pharmacy whose `billing_account_id` is this account, in
   * the order `orderOwnerPharmacies` gives. Built from the shop rows already
   * read for `shopCount`, so it costs no query, and `shopCount` is its length.
   */
  pharmacies: readonly OwnerPharmacy[];
  shopCount: number;
  activeMemberCount: number;
  tier: string;
  status: string;
  /** Whichever of paid_through / grace_ends_at / trial_ends_at applies, or null. */
  accessEndsAt: string | null;
  createdAt: string;
}

/** The access end an entitlement implies, without re-deriving entitlement rules. */
export function accessEndsAt(entitlement: EntitlementRow | undefined): string | null {
  if (!entitlement) return null;
  if (entitlement.status === 'trialing') return entitlement.trialEndsAt;
  return entitlement.graceEndsAt ?? entitlement.paidThrough ?? null;
}

/** Code-unit order: the same answer on every machine, whatever its locale. */
function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** Earliest first; a date that does not parse goes after every one that does. */
function compareJoined(left: string, right: string): number {
  const leftMs = Date.parse(left);
  const rightMs = Date.parse(right);
  const leftReadable = Number.isFinite(leftMs);
  const rightReadable = Number.isFinite(rightMs);
  if (leftReadable && rightReadable) return Math.sign(leftMs - rightMs);
  if (leftReadable !== rightReadable) return leftReadable ? -1 : 1;
  return compareText(left, right);
}

/**
 * One owner's pharmacies in ONE fixed order, whatever order the rows arrived
 * in: the open ones first, then the closed ones (`archived_at` set). Within
 * each, the main pharmacy (`billing_accounts.primary_shop_id`) first, then the
 * others by the day each joined, oldest first, then by id. So a CLOSED main
 * pharmacy comes after every open one. The shop read is newest first, and a
 * list that reshuffled between two visits would make "the first three" on the
 * owner list a different three each time.
 */
export function orderOwnerPharmacies<Shop extends Pick<ShopRow, 'id' | 'createdAt' | 'archivedAt'>>(
  shops: readonly Shop[],
  primaryShopId: string | null,
): Shop[] {
  return [...shops].sort((left, right) => {
    const leftIsClosed = left.archivedAt !== null;
    const rightIsClosed = right.archivedAt !== null;
    if (leftIsClosed !== rightIsClosed) return leftIsClosed ? 1 : -1;
    const leftIsMain = left.id === primaryShopId;
    const rightIsMain = right.id === primaryShopId;
    if (leftIsMain !== rightIsMain) return leftIsMain ? -1 : 1;
    return compareJoined(left.createdAt, right.createdAt) || compareText(left.id, right.id);
  });
}

/**
 * The shops of each owner account, keyed by `billing_account_id`, in the order
 * given. A shop not linked to an owner account yet (`billing_account_id` null,
 * the pre-B4 state) is in no group: it is counted against nobody.
 */
export function groupShopsByOwner<Shop extends Pick<ShopRow, 'billingAccountId'>>(
  shops: readonly Shop[],
): Map<string, Shop[]> {
  const groups = new Map<string, Shop[]>();
  for (const shop of shops) {
    if (shop.billingAccountId === null) continue;
    const group = groups.get(shop.billingAccountId) ?? [];
    group.push(shop);
    groups.set(shop.billingAccountId, group);
  }
  return groups;
}

/**
 * How many owners the given pharmacies belong to: the distinct
 * `billing_account_id`s among them. A pharmacy with no owner account adds
 * nobody. Read from shop rows a page already holds, so it costs no query.
 */
export function countOwners(shops: readonly Pick<ShopRow, 'billingAccountId'>[]): number {
  return groupShopsByOwner(shops).size;
}

/**
 * How many of the given pharmacies are linked to no owner account yet
 * (`billing_account_id` null, the pre-B4 state): exactly the ones
 * `countOwners` leaves out. A page that says how many owners its pharmacies
 * belong to says this too, or "N owners" would read as covering every
 * pharmacy. From the same rows, so it costs no query.
 */
export function countShopsWithoutOwner(shops: readonly Pick<ShopRow, 'billingAccountId'>[]): number {
  return shops.filter((shop) => shop.billingAccountId === null).length;
}

export function summarizeAccounts(input: {
  accounts: readonly AccountRow[];
  shops: readonly ShopRow[];
  memberships: readonly MembershipRow[];
  entitlements: readonly EntitlementRow[];
}): AccountSummary[] {
  const shopsById = new Map(input.shops.map((shop) => [shop.id, shop]));
  const entitlementByAccount = new Map(
    input.entitlements.map((entitlement) => [entitlement.billingAccountId, entitlement]),
  );
  // One pass over the shops: an owner's pharmacies AND their count come from
  // the same group, so the row's list and its number cannot disagree.
  const shopsByOwner = groupShopsByOwner(input.shops);

  const memberCounts = new Map<string, number>();
  for (const membership of input.memberships) {
    if (!membership.isActive) continue;
    memberCounts.set(
      membership.billingAccountId,
      (memberCounts.get(membership.billingAccountId) ?? 0) + 1,
    );
  }

  return input.accounts
    .map((account) => {
      const entitlement = entitlementByAccount.get(account.id);
      const pharmacies = orderOwnerPharmacies(shopsByOwner.get(account.id) ?? [], account.primaryShopId).map(
        (shop): OwnerPharmacy => ({ id: shop.id, name: shop.name, archivedAt: shop.archivedAt }),
      );
      return {
        id: account.id,
        primaryShopId: account.primaryShopId,
        primaryShopName: shopsById.get(account.primaryShopId)?.name ?? EMPTY_VALUE,
        pharmacies,
        shopCount: pharmacies.length,
        activeMemberCount: memberCounts.get(account.id) ?? 0,
        tier: entitlement?.tier ?? 'free',
        status: entitlement?.status ?? 'unknown',
        accessEndsAt: accessEndsAt(entitlement),
        createdAt: account.createdAt,
      };
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export interface SubscriptionSummary {
  id: string;
  billingAccountId: string;
  accountLabel: string;
  tier: string;
  billingCycle: string;
  status: string;
  /** The plan_offerings amount for this tier and cycle, NOT a charged amount. */
  billedAmountPaisa: Paisa;
  paidThrough: string;
  graceEndsAt: string | null;
  entitlementStatus: string;
  provider: string;
}

export function summarizeSubscriptions(input: {
  subscriptions: readonly SubscriptionRow[];
  entitlements: readonly EntitlementRow[];
  offerings: readonly OfferingRow[];
  accounts: readonly AccountSummary[];
}): SubscriptionSummary[] {
  const entitlementByAccount = new Map(
    input.entitlements.map((entitlement) => [entitlement.billingAccountId, entitlement]),
  );
  const accountLabels = new Map(input.accounts.map((account) => [account.id, account.primaryShopName]));
  const offeringAmounts = new Map(
    input.offerings.map((offering) => [offering.tier + ':' + offering.billingCycle, offering.amountPaisa]),
  );

  return input.subscriptions
    .map((subscription) => ({
      id: subscription.id,
      billingAccountId: subscription.billingAccountId,
      accountLabel: accountLabels.get(subscription.billingAccountId) ?? EMPTY_VALUE,
      tier: subscription.tier,
      billingCycle: subscription.billingCycle,
      status: subscription.status,
      billedAmountPaisa:
        offeringAmounts.get(subscription.tier + ':' + subscription.billingCycle) ?? ZERO_PAISA,
      paidThrough: subscription.paidThrough,
      graceEndsAt: subscription.graceEndsAt,
      entitlementStatus: entitlementByAccount.get(subscription.billingAccountId)?.status ?? 'unknown',
      provider: subscription.provider,
    }))
    .sort((left, right) => right.paidThrough.localeCompare(left.paidThrough));
}

export interface PaymentOrderSummary extends PaymentOrderRow {
  accountLabel: string;
  /** How many provider events this order has, and the latest processing status. */
  eventCount: number;
  latestEventStatus: string | null;
  /**
   * Still open AND already past expires_at, decided with the same instant the
   * rows were read at. The page must not call Date.now() while rendering — a
   * Server Component has to be pure — and the write action re-checks both
   * conditions in its own UPDATE guard anyway, so a stale list cannot become a
   * wrong write.
   */
  isStaleOpen: boolean;
}

export function isStaleOpenOrder(order: Pick<PaymentOrderRow, 'status' | 'expiresAt'>, now: number): boolean {
  if (order.status !== 'created' && order.status !== 'pending') return false;
  const expiresAt = Date.parse(order.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt <= now;
}

export function summarizePaymentOrders(input: {
  orders: readonly PaymentOrderRow[];
  events: readonly ProviderEventRow[];
  accounts: readonly AccountSummary[];
  now: number;
}): PaymentOrderSummary[] {
  const accountLabels = new Map(input.accounts.map((account) => [account.id, account.primaryShopName]));
  const eventsByOrder = new Map<string, ProviderEventRow[]>();
  for (const event of input.events) {
    if (event.paymentOrderId === null) continue;
    const bucket = eventsByOrder.get(event.paymentOrderId) ?? [];
    bucket.push(event);
    eventsByOrder.set(event.paymentOrderId, bucket);
  }

  return input.orders
    .map((order) => {
      const events = [...(eventsByOrder.get(order.id) ?? [])]
        .sort((left, right) => right.receivedAt.localeCompare(left.receivedAt));
      return {
        ...order,
        accountLabel: accountLabels.get(order.billingAccountId) ?? EMPTY_VALUE,
        eventCount: events.length,
        latestEventStatus: events[0]?.processingStatus ?? null,
        isStaleOpen: isStaleOpenOrder(order, input.now),
      };
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export interface ShopDetailView {
  shop: ShopRow;
  accountId: string | null;
  tier: string;
  entitlementStatus: string;
  accessEndsAt: string | null;
  activeStaffCount: number;
  memberships: readonly MembershipRow[];
  /**
   * §8.2's owner information, and the shop's last synced change.
   *
   * GATE 5 FINDING 16: both were specified and absent from the detail model.
   * The owner is resolved from `users` by the shop's `owner_id`; null means the
   * row could not be read, which is a different thing from an absent owner and
   * the page says so.
   *
   * `lastSyncedChangeAt` is `shops.updated_at` — the last change that SYNCED,
   * not the last time somebody opened the app. The initial schema keeps the
   * CLIENT's timestamp for last-write-wins and has no `updated_at` trigger, so
   * calling it "last seen" would be a claim the data cannot support. The
   * pharmacy list already uses this wording.
   */
  ownerName: string | null;
  ownerPhone: string | null;
  lastSyncedChangeAt: string | null;
  /**
   * FOUNDER DECISION 1, 2026-10-30. There is deliberately NO per-pharmacy money
   * field here. A per-pharmacy gross-sales amount used to be, and removing it
   * is an approved change to §8.2 rather than a tidy-up: while one pharmacy's
   * gross
   * was published, a platform net aggregate could be differenced against the
   * published grosses to recover a single pharmacy's refunds, and no value of
   * k prevented it.
   *
   * A count is not an amount, so this one stays.
   */
  saleCountToday: number;
}

export function sumPaisa(values: readonly number[]): Paisa {
  // asPaisa validates each integer at the boundary; the branded add is what
  // keeps the total from drifting into float arithmetic.
  let total: Paisa = ZERO_PAISA;
  for (const value of values) total = addPaisa(total, asPaisa(value));
  return total;
}

// ---------------------------------------------------------------- labels

const TIER_LABELS: Readonly<Record<string, string>> = Object.freeze({
  free: 'Free',
  pro: 'Pro',
  ultra: 'Ultra',
});

const STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Past due',
  grace: 'Grace',
  canceled: 'Canceled',
  expired: 'Expired',
  created: 'Created',
  pending: 'Pending',
  verified: 'Verified',
  failed: 'Failed',
  read_only: 'Read-only',
  received: 'Received',
  rejected: 'Rejected',
  unknown: 'Unknown',
});

/** Own-property lookup, so an inherited name cannot resolve to a label. */
function ownLabel(table: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}

export function tierLabel(tier: string): string {
  return ownLabel(TIER_LABELS, tier) ?? tier;
}

export function statusLabel(status: string): string {
  return ownLabel(STATUS_LABELS, status) ?? status;
}

/**
 * Migration 42 (founder 2026-11-22): an admin plan grant is stored with
 * billing_cycle 'grant'. Nothing is billed for it, so no price, run rate or
 * "next billing" may be read off it. A verified payment later overwrites the
 * cycle with the order's monthly/annual, so this marks exactly the rows that
 * are still free grants.
 */
export const ADMIN_GRANT_CYCLE = 'grant';

export function isAdminGrantCycle(cycle: string | undefined): boolean {
  return cycle === ADMIN_GRANT_CYCLE;
}

export function billingCycleLabel(cycle: string): string {
  if (cycle === 'monthly') return 'Monthly';
  if (cycle === 'annual') return 'Annual';
  if (isAdminGrantCycle(cycle)) return 'Admin grant';
  return cycle;
}

/**
 * A UTC timestamp as a Dhaka-day date, matching the registration dates the
 * pharmacy list already shows. Fixed +06:00: Bangladesh has no DST.
 */
export function formatDhakaDate(timestamp: string | null): string {
  if (timestamp === null) return EMPTY_VALUE;
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed)) return EMPTY_VALUE;
  const shifted = new Date(parsed + 6 * 60 * 60 * 1_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

export function formatDhakaDateTime(timestamp: string | null): string {
  if (timestamp === null) return EMPTY_VALUE;
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed)) return EMPTY_VALUE;
  const shifted = new Date(parsed + 6 * 60 * 60 * 1_000);
  const hours = String(shifted.getUTCHours()).padStart(2, '0');
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0');
  return formatDhakaDate(timestamp) + ' ' + hours + ':' + minutes;
}

export function formatCount(value: number): string {
  return Number.isFinite(value) ? String(value) : EMPTY_VALUE;
}

export { EMPTY_VALUE };
