// Pure presentation helpers for the subscription-income page (app/revenue)
// and the reports page (app/reports). No imports of data or server modules,
// no clock: every function takes what it needs, so the unit tests in
// lib/adminIncomePresentation.test.ts can pin them.
//
// No money arithmetic lives here (CLAUDE.md rule 10). An income "what-if" was
// drafted in the redesign and held back until the founder approves it — see
// git history (commit bf9c46c) to bring it back.

import type { Translate } from '../i18n/translate';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
