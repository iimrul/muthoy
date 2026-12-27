// Pure presentation helpers for the subscription-income page (app/revenue)
// and the reports page (app/reports). No imports of data or server modules,
// no clock: every function takes what it needs, so the unit tests in
// lib/adminIncomePresentation.test.ts can pin the arithmetic.
//
// THE WHAT-IF IS AN ILLUSTRATION. It is never stored, never sent anywhere and
// never called a forecast. It starts from two figures the page already shows
// (the monthly run rate and how many owners' priced subscriptions make it up)
// and assumes each extra owner pays today's AVERAGE.
//
// Why the average, when plan_offerings does hold every plan's price: an extra
// owner could take any plan on any billing cycle, so no single price is the
// right one, and today's average is the mix owners actually chose. It also
// keeps the card to figures the page already holds: no second read and no
// second pricing of the run rate. A plan an admin gave for free is not in the
// run rate, so it is not in the average either.
//
// NO IMPORTS, on purpose: the client half (components/money/IncomeWhatIf.tsx)
// imports `clampIndex`, `typedIndex` and `whatIfLead` from here, and a client
// file must not reach the translator or the dictionary.

/** A translator, as far as `formatMonthLabel` needs one: English in, words out. */
type WordTranslator = (english: string) => string;

/** The largest "more owners" a reader can choose on the slider. */
export const WHAT_IF_MAX_MORE = 200;

const MONTHS_PER_YEAR = 12;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface WhatIfInput {
  /** Today's monthly run rate, in paisa. */
  monthlyPaisa: number;
  /** How many priced subscriptions make up that run rate: one per owner. */
  pricedCount: number;
}

export interface WhatIfResult {
  /** The average an owner on a paid plan pays a month today, in whole paisa. */
  averagePaisa: number;
  /** The illustrated monthly figure with `more` extra payers, in whole paisa. */
  monthlyPaisa: number;
  /** Twelve of those months, in whole paisa. */
  yearlyPaisa: number;
}

/** A whole number between 0 and the maximum; anything else becomes 0 or the cap. */
export function clampMore(more: number, max: number = WHAT_IF_MAX_MORE): number {
  if (!Number.isFinite(more) || more <= 0) return 0;
  return Math.min(Math.floor(more), Math.max(0, Math.floor(max)));
}

/**
 * The text of the slider or the number box as a slider position: blank or not
 * a number is 0, a fraction is rounded down, a negative is 0 and anything past
 * `max` is `max`.
 */
export function clampIndex(text: string, max: number = WHAT_IF_MAX_MORE): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 0;
  return clampMore(Number(trimmed), max);
}

/**
 * What the number box holds, as a slider position, or null while it is blank
 * or not a number yet. Null means "keep the figures where they are": clearing
 * the box to type a new number must not snap them back to today.
 */
export function typedIndex(text: string, max: number = WHAT_IF_MAX_MORE): number | null {
  const trimmed = text.trim();
  if (trimmed.length === 0 || !Number.isFinite(Number(trimmed))) return null;
  return clampIndex(trimmed, max);
}

/** The sentence before the figures, already translated, for each case. */
export interface WhatIfLeadWords {
  /** No extra owner: the figures are today's. */
  today: string;
  /** Exactly one extra owner. */
  one: string;
  /** Two or more; holds `{count}` where the number goes. */
  many: string;
}

/** The sentence before the figures for `more` extra owners. */
export function whatIfLead(more: number, words: WhatIfLeadWords): string {
  const count = clampMore(more, Number.MAX_SAFE_INTEGER);
  if (count === 0) return words.today;
  if (count === 1) return words.one;
  return words.many.split('{count}').join(String(count));
}

/**
 * The illustrated income with `more` extra owners on a paid plan, or null when
 * there is nothing to work from (nobody pays for a plan, or no figure).
 */
export function incomeWhatIf(input: WhatIfInput, more: number): WhatIfResult | null {
  const { monthlyPaisa, pricedCount } = input;
  if (!Number.isFinite(monthlyPaisa) || monthlyPaisa <= 0) return null;
  if (!Number.isFinite(pricedCount) || pricedCount < 1) return null;
  const extra = clampMore(more, Number.MAX_SAFE_INTEGER);
  const count = Math.floor(pricedCount);
  // Total × (count + extra) / count, rounded once: the same as adding the
  // average per extra payer, without rounding the average first.
  const monthly = Math.round((monthlyPaisa * (count + extra)) / count);
  return {
    averagePaisa: Math.round(monthlyPaisa / count),
    monthlyPaisa: monthly,
    yearlyPaisa: monthly * MONTHS_PER_YEAR,
  };
}

/**
 * True when owners do pay, but not one of their plans matched a price, so
 * nothing is counted for a reason other than "nobody pays". The revenue page
 * then says the plans have no price, because "nobody pays" would be untrue.
 * `counted` and `unpriced` are the run rate's own two counts.
 */
export function hasOnlyUnpricedPlans(counted: number, unpriced: number): boolean {
  return unpriced > 0 && !(counted >= 1);
}

/**
 * True when owners pay for priced plans AND for plans with no price. The
 * what-if then works from the priced ones alone, so its "owners paying" figure
 * is the priced count, and the card says how many paid plans are left out:
 * without that it reads as fewer owners paying than really do. The run rate's
 * own two counts again; never true together with `hasOnlyUnpricedPlans`.
 */
export function hasSomeUnpricedPlans(counted: number, unpriced: number): boolean {
  return unpriced > 0 && counted >= 1;
}

/** One result per slider position, 0 to `max` extra owners. Empty when there is nothing to work from. */
export function whatIfSteps(input: WhatIfInput, max: number = WHAT_IF_MAX_MORE): WhatIfResult[] {
  if (incomeWhatIf(input, 0) === null) return [];
  const steps: WhatIfResult[] = [];
  for (let more = 0; more <= clampMore(max, max); more += 1) {
    const step = incomeWhatIf(input, more);
    if (step !== null) steps.push(step);
  }
  return steps;
}

/** "2026-09" -> "Sep 2026" (Bengali month through `t`). Anything else is returned unchanged. */
export function formatMonthLabel(month: string, t?: WordTranslator): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (match === null) return month;
  const name = MONTHS[Number(match[2]) - 1];
  if (name === undefined) return month;
  return (t === undefined ? name : t(name)) + ' ' + match[1];
}

/**
 * A report cell as a number for a chart: an EMPTY cell is a withheld bucket
 * and stays null (never 0); text that is not a number is null too.
 */
export function reportCellNumber(cell: string | undefined): number | null {
  if (cell === undefined) return null;
  const trimmed = cell.trim();
  if (trimmed.length === 0) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** Indexes of the columns (after the first) whose every filled cell is a number. */
export function numericColumnIndexes(rows: readonly (readonly string[])[]): number[] {
  const first = rows[0];
  if (first === undefined) return [];
  const indexes: number[] = [];
  for (let column = 1; column < first.length; column += 1) {
    const filled = rows.map((row) => row[column] ?? '').filter((cell) => cell.trim().length > 0);
    if (filled.every((cell) => reportCellNumber(cell) !== null)) indexes.push(column);
  }
  return indexes;
}

// A payment order's status colour and order live in one place,
// lib/adminBillingPresentation.ts (PAYMENT_STATE_ORDER, paymentStateSeries),
// so the payments page and the revenue page always agree.

/** The chart colour of each paid plan; anything else is neutral. */
export function planSeries(tier: string): number {
  if (tier === 'pro') return 1;
  if (tier === 'ultra') return 4;
  return 0;
}
