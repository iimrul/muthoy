// Pure presentation helpers for the pharmacy pages (app/pharmacies and
// app/shops/[id]). No imports, no clock, no reads: every function takes what
// the page already holds and returns a fact the page then puts into words.
//
// The words themselves stay in the components, as `t('…')` literals, so the
// translation-completeness scan can see every one of them.

const DAY_MS = 24 * 60 * 60 * 1000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** The list filters a reader can set. `page`, `pageSize` and `sort` only arrange. */
export interface PharmacyListFilters {
  search?: string;
  district?: string;
  plan?: string;
  status?: string;
  from?: string;
  to?: string;
}

/**
 * Whether the list is narrowed at all. A date range counts: with only a
 * "joined between" in the URL an empty list means "none joined then", not
 * "none has ever joined".
 */
export function hasListFilter(query: PharmacyListFilters): boolean {
  return [query.search, query.district, query.plan, query.status, query.from, query.to].some(
    (value) => (value ?? '').trim().length > 0,
  );
}

/** How a pharmacy's own app is allowed to work, in three plain states. */
export type ShopAccessKind = 'working' | 'limited' | 'other';

export function shopAccessKind(commercialStatus: string): ShopAccessKind {
  if (commercialStatus === 'active') return 'working';
  if (commercialStatus === 'read_only') return 'limited';
  return 'other';
}

/** Why a pharmacy was limited, for the reasons the server is known to write. */
export type ShopLimitReason = 'none' | 'shop_limit' | 'staff_limit' | 'other';

export function shopLimitReason(reason: string | null): ShopLimitReason {
  if (reason === null || reason.trim() === '') return 'none';
  if (reason === 'plan_shop_limit') return 'shop_limit';
  if (reason === 'plan_staff_limit') return 'staff_limit';
  return 'other';
}

/** "Banani, Dhaka", "Dhaka", or null when neither is known. */
export function placeLine(thana: string | null, district: string | null): string | null {
  const parts = [thana, district]
    .map((part) => (part ?? '').trim())
    .filter((part) => part.length > 0);
  const unique = parts.filter((part, index) => parts.indexOf(part) === index);
  return unique.length === 0 ? null : unique.join(', ');
}

/** The Latin-letters name, only when it says something the name does not. */
export function otherName(name: string, nameEn: string | null): string | null {
  const other = (nameEn ?? '').trim();
  return other.length === 0 || other === name.trim() ? null : other;
}

/**
 * Whole Bangladesh calendar days from the page's clock to a timestamp:
 * 0 = today, 3 = in three days, -2 = two days ago. Null when unknown.
 * `nowMs` is the page's single clock reading; this never reads the time.
 */
export function daysUntil(timestamp: string | null, nowMs: number): number | null {
  if (timestamp === null || !Number.isFinite(nowMs)) return null;
  const instant = Date.parse(timestamp);
  if (!Number.isFinite(instant)) return null;
  const dayOf = (ms: number) => Math.floor((ms + DHAKA_OFFSET_MS) / DAY_MS);
  return dayOf(instant) - dayOf(nowMs);
}

/** When the plan stops, as a state the page can word and colour. */
export type PlanEndState = 'unknown' | 'ended' | 'today' | 'soon' | 'later';

/** Seven days or fewer is "soon": the same window the dashboard warns about. */
export const PLAN_ENDS_SOON_DAYS = 7;

export function planEndState(days: number | null): PlanEndState {
  if (days === null) return 'unknown';
  if (days < 0) return 'ended';
  if (days === 0) return 'today';
  if (days <= PLAN_ENDS_SOON_DAYS) return 'soon';
  return 'later';
}

export interface MembershipLike {
  role: string;
  isActive: boolean;
}

/** Who can use the pharmacy, counted by role. Paused people are counted apart. */
export interface PeopleBreakdown {
  owners: number;
  managers: number;
  staff: number;
  /** Any other role a newer app might write. */
  others: number;
  paused: number;
  total: number;
}

export function peopleBreakdown(memberships: readonly MembershipLike[]): PeopleBreakdown {
  const result = { owners: 0, managers: 0, staff: 0, others: 0, paused: 0, total: memberships.length };
  for (const member of memberships) {
    if (!member.isActive) result.paused += 1;
    else if (member.role === 'owner') result.owners += 1;
    else if (member.role === 'manager') result.managers += 1;
    else if (member.role === 'staff') result.staff += 1;
    else result.others += 1;
  }
  return result;
}

/** A membership role, as the key of a word the page translates. */
export type MemberRoleKind = 'owner' | 'manager' | 'staff' | 'other';

export function memberRoleKind(role: string): MemberRoleKind {
  if (role === 'owner' || role === 'manager' || role === 'staff') return role;
  return 'other';
}

/** Open and finished support cases. `isOpen` is decided by lib/adminSupport.ts. */
export function caseCounts(cases: readonly { isOpen: boolean }[]): { open: number; done: number; total: number } {
  const open = cases.filter((entry) => entry.isOpen).length;
  return { open, done: cases.length - open, total: cases.length };
}
