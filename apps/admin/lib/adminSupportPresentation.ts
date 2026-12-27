// Pure presentation helpers for the support page (app/support): how a case's
// status, priority and kind are SHOWN, and the small counts the page draws.
// No request, no database, no React. Unit-tested in
// lib/adminSupportPresentation.test.ts.
//
// The stored keys ('open', 'urgent', 'sync') stay what the forms post and what
// the queries filter on: only the word a reader sees changes here. Every word
// is a literal inside `t(...)`, so the translation scan finds it; a key this
// file does not know is humanised (never printed raw) and stays English.

import {
  ADMIN_SUPPORT_CATEGORY_VALUES,
  ADMIN_SUPPORT_PRIORITY_VALUES,
  ADMIN_SUPPORT_STATUS_VALUES,
} from '@muthoy/validation';
import type { Translate } from '../i18n/translate';
import { humanizeKey, type Tone } from './adminPresentation';

/** A word for a stored key, and whether it came from the known list. */
export interface SupportWord {
  text: string;
  /** False for a key this file does not know: the text is then English. */
  isKnown: boolean;
}

function unknownWord(key: string): SupportWord {
  return { text: humanizeKey(key), isKnown: false };
}

/** "open" -> "Open", "pending" -> "Waiting", … */
export function supportStatusWord(status: string, t: Translate): SupportWord {
  switch (status) {
    case 'open':
      return { text: t('Open'), isKnown: true };
    case 'pending':
      return { text: t('Waiting'), isKnown: true };
    case 'resolved':
      return { text: t('Resolved'), isKnown: true };
    case 'closed':
      return { text: t('Closed'), isKnown: true };
    default:
      return unknownWord(status);
  }
}

export function supportPriorityWord(priority: string, t: Translate): SupportWord {
  switch (priority) {
    case 'low':
      return { text: t('Low'), isKnown: true };
    case 'normal':
      return { text: t('Normal'), isKnown: true };
    case 'high':
      return { text: t('High'), isKnown: true };
    case 'urgent':
      return { text: t('Urgent'), isKnown: true };
    default:
      return unknownWord(priority);
  }
}

export function supportCategoryWord(category: string, t: Translate): SupportWord {
  switch (category) {
    case 'onboarding':
      return { text: t('Getting started'), isKnown: true };
    case 'sync':
      return { text: t('Sync'), isKnown: true };
    case 'payment':
      return { text: t('Payment'), isKnown: true };
    case 'data':
      return { text: t('Data'), isKnown: true };
    case 'device':
      return { text: t('Phone or device'), isKnown: true };
    case 'account':
      return { text: t('Account'), isKnown: true };
    case 'other':
      return { text: t('Other'), isKnown: true };
    default:
      return unknownWord(category);
  }
}

const STATUS_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  open: 'attention',
  pending: 'info',
  resolved: 'good',
  closed: 'neutral',
});

const PRIORITY_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  low: 'neutral',
  normal: 'neutral',
  high: 'attention',
  urgent: 'problem',
});

/** The badge colour of a case status. Unknown keys are neutral. */
export function supportStatusTone(status: string): Tone {
  return Object.hasOwn(STATUS_TONES, status) ? (STATUS_TONES[status] ?? 'neutral') : 'neutral';
}

/** The badge colour of a priority. Unknown keys are neutral. */
export function supportPriorityTone(priority: string): Tone {
  return Object.hasOwn(PRIORITY_TONES, priority) ? (PRIORITY_TONES[priority] ?? 'neutral') : 'neutral';
}

/** The select options of a form or filter: the stored key as value, a word as label. */
export interface SupportOption {
  value: string;
  label: string;
}

export function supportStatusOptions(t: Translate): readonly SupportOption[] {
  return ADMIN_SUPPORT_STATUS_VALUES.map((value) => ({
    value,
    label: supportStatusWord(value, t).text,
  }));
}

export function supportPriorityOptions(t: Translate): readonly SupportOption[] {
  return ADMIN_SUPPORT_PRIORITY_VALUES.map((value) => ({
    value,
    label: supportPriorityWord(value, t).text,
  }));
}

export function supportCategoryOptions(t: Translate): readonly SupportOption[] {
  return ADMIN_SUPPORT_CATEGORY_VALUES.map((value) => ({
    value,
    label: supportCategoryWord(value, t).text,
  }));
}

/**
 * How many cases of each kind, in the fixed category order, zeros included.
 * A case with a kind the list does not know is counted under its own key at
 * the end, so the counts always add up to the number of cases.
 */
export function supportCategoryCounts(
  cases: readonly { category: string }[],
): readonly { category: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const category of ADMIN_SUPPORT_CATEGORY_VALUES) counts.set(category, 0);
  for (const entry of cases) counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
  return [...counts.entries()].map(([category, count]) => ({ category, count }));
}

/**
 * The link to one case, keeping the list's filters, so closing the case
 * returns to the same list rather than to an unfiltered one.
 */
export function supportCaseHref(filters: { status: string; search: string }, caseId: string): string {
  const params = new URLSearchParams();
  if (filters.status.length > 0) params.set('status', filters.status);
  if (filters.search.length > 0) params.set('search', filters.search);
  params.set('case', caseId);
  return '?' + params.toString();
}

/** The list with the same filters and no case open. */
export function supportListHref(filters: { status: string; search: string }): string {
  const params = new URLSearchParams();
  if (filters.status.length > 0) params.set('status', filters.status);
  if (filters.search.length > 0) params.set('search', filters.search);
  const query = params.toString();
  return query.length > 0 ? '?' + query : '/support';
}
