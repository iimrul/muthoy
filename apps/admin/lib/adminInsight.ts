// Pure presentation helpers for the insight pages (app/analytics, app/maps).
//
// No imports and no reads: every function here shapes figures a page already
// holds. Nothing in this file decides what is withheld — the pages keep that
// decision, and these helpers refuse to total a series that has a gap in it.

/**
 * The chart colour of a plan tier, the same on every insight surface (the
 * plan split on /analytics and the map legend on /maps). Pro is the brand
 * series, Ultra the fourth series, Free and anything unknown the neutral axis
 * colour (0). Colour follows the plan, never its rank.
 */
const PLAN_SERIES: ReadonlyMap<string, number> = new Map([
  ['pro', 1],
  ['ultra', 4],
]);

export function planSeries(plan: string): number {
  return PLAN_SERIES.get(plan) ?? 0;
}

/**
 * The sum of a series, or `null` when ANY value in it is hidden.
 *
 * A total over a series with a gap is a second, looser publication of the
 * hidden part (total minus the visible values = the hidden ones), so it is not
 * computed at all. An empty series is a real zero.
 */
export function totalWhenNothingHidden(values: readonly (number | null)[]): number | null {
  let total = 0;
  for (const value of values) {
    if (value === null) return null;
    total += value;
  }
  return total;
}

/**
 * The largest value and its position, or `null` when any value is hidden,
 * the series is empty, or the largest value is zero (a "busiest" zero is not
 * a busiest anything). Ties go to the earliest position.
 */
export function peakWhenNothingHidden(
  values: readonly (number | null)[],
): { value: number; index: number } | null {
  let peak: { value: number; index: number } | null = null;
  for (const [index, value] of values.entries()) {
    if (value === null) return null;
    if (peak === null || value > peak.value) peak = { value, index };
  }
  return peak !== null && peak.value > 0 ? peak : null;
}

export interface DistrictCount {
  /** The district as the shop rows carry it, trimmed; `null` when none is given. */
  district: string | null;
  count: number;
}

/**
 * Registered pharmacies per district, largest first. Ties are in name order,
 * and pharmacies with no district come last whatever their count, so the
 * ranking is about places.
 */
export function districtCounts(
  rows: readonly { district: string | null }[],
): DistrictCount[] {
  const counts = new Map<string | null, number>();
  for (const row of rows) {
    const trimmed = row.district?.trim() ?? '';
    const key = trimmed.length > 0 ? trimmed : null;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([district, count]) => ({ district, count }))
    .sort((left, right) => {
      if (left.district === null) return 1;
      if (right.district === null) return -1;
      return right.count - left.count || left.district.localeCompare(right.district);
    });
}

/** A link to the pharmacy list narrowed to one district. */
export function districtListHref(district: string): string {
  return '/pharmacies?district=' + encodeURIComponent(district);
}
