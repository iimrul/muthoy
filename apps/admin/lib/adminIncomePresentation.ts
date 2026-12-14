// Pure presentation helpers for the subscription-income page (app/revenue)
// and the reports page (app/reports). No imports of data or server modules,
// no clock: every function takes what it needs, so the unit tests in
// lib/adminIncomePresentation.test.ts can pin the arithmetic.
//
// THE WHAT-IF IS AN ILLUSTRATION. It is never stored, never sent anywhere and
// never called a forecast. It starts from two figures the page already shows
// (the monthly run rate and how many priced subscriptions make it up) and
// assumes each extra paying pharmacy pays today's AVERAGE. No shared constant
// holds an authoritative plan price, so the average is the honest basis and
// the page says so.

import type { Translate } from '../i18n/translate';

/** The largest "more pharmacies" a reader can choose on the slider. */
export const WHAT_IF_MAX_MORE = 200;

const MONTHS_PER_YEAR = 12;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface WhatIfInput {
  /** Today's monthly run rate, in paisa. */
  monthlyPaisa: number;
  /** How many priced subscriptions make up that run rate. */
  pricedCount: number;
}

export interface WhatIfResult {
  /** The average a paying pharmacy pays a month today, in whole paisa. */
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
 * The illustrated income with `more` extra paying pharmacies, or null when
 * there is nothing to project from (no priced subscription, or no figure).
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

/** One result per slider position, 0 to `max` extra payers. Empty when there is nothing to project. */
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
export function formatMonthLabel(month: string, t?: Translate): string {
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
