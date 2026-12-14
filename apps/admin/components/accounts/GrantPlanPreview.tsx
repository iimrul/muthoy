'use client';

// The plan-grant PREVIEW (the "simulator" the founder asked for). It sits
// inside the grant form and listens to that form's own `tier` and `days`
// fields, so the form itself (its fields, names, action and the server's
// validation) is exactly what it was: this component adds no field and sends
// nothing. Without JavaScript it still shows the preview for the starting
// values.
//
// It DECIDES NOTHING. The dates are the server rule mirrored by the pure
// helper in lib/adminAccountsPresentation.ts, and the box says so: the server
// sets the final dates when the grant runs. Presentational only: every word
// arrives translated, every date as a number, and the only imports are that
// helper (no imports of its own) and the PeriodBar drawing.

import { useEffect, useRef, useState } from 'react';
import {
  formatDhakaDay,
  parseGrantDays,
  previewPlanGrant,
  type PeriodSegment,
} from '../../lib/adminAccountsPresentation';
import PeriodBar from './PeriodBar';

export interface GrantPreviewWords {
  title: string;
  paidUntil: string;
  extraUntil: string;
  alreadyPaid: string;
  newDays: string;
  extraTime: string;
  today: string;
  startsToday: string;
  startsAfterPaid: string;
  invalidDays: string;
  finePrint: string;
  /** Holds `{paid}` and `{extra}`: the bar's accessible name. */
  summary: string;
}

interface GrantPlanPreviewProps {
  /** The page's one clock. */
  nowMs: number;
  /** The paid-through date the server would extend from, or null. */
  basePaidThroughMs: number | null;
  initialDays: number;
  initialTier: string;
  monthNames: readonly string[];
  /** Per plan key: the sentence shown when choosing it changes the plan, or ''. */
  changeWarnings: Readonly<Record<string, string>>;
  words: GrantPreviewWords;
}

function readField(form: HTMLFormElement, name: string): string {
  const field = form.elements.namedItem(name);
  return field instanceof HTMLInputElement || field instanceof HTMLSelectElement ? field.value : '';
}

export default function GrantPlanPreview({
  nowMs,
  basePaidThroughMs,
  initialDays,
  initialTier,
  monthNames,
  changeWarnings,
  words,
}: GrantPlanPreviewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [daysText, setDaysText] = useState(String(initialDays));
  const [tier, setTier] = useState(initialTier);

  useEffect(() => {
    const form = rootRef.current?.closest('form');
    if (form === null || form === undefined) return undefined;
    const sync = () => {
      setDaysText(readField(form, 'days'));
      setTier(readField(form, 'tier'));
    };
    // A browser may restore typed values on "back": read them once, then follow edits.
    const first = window.setTimeout(sync, 0);
    form.addEventListener('input', sync);
    form.addEventListener('change', sync);
    return () => {
      window.clearTimeout(first);
      form.removeEventListener('input', sync);
      form.removeEventListener('change', sync);
    };
  }, []);

  const days = parseGrantDays(daysText);
  const preview =
    days === null ? null : previewPlanGrant({ nowMs, currentPaidThroughMs: basePaidThroughMs, days });
  const warning = changeWarnings[tier] ?? '';

  let body;
  if (preview === null) {
    body = <p className="m-0 text-small font-medium text-warning">{words.invalidDays}</p>;
  } else {
    const paid = formatDhakaDay(preview.paidThroughMs, monthNames);
    const extra = formatDhakaDay(preview.extraTimeEndsMs, monthNames);
    const segments: PeriodSegment[] = [
      ...(preview.extendsCurrent
        ? [{ id: 'already', kind: 'paid' as const, fromMs: nowMs, toMs: preview.startMs }]
        : []),
      { id: 'new', kind: 'new', fromMs: preview.startMs, toMs: preview.paidThroughMs },
      { id: 'extra', kind: 'extra', fromMs: preview.paidThroughMs, toMs: preview.extraTimeEndsMs },
    ];
    body = (
      <>
        <dl className="m-0 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-small text-midGray">{words.paidUntil}</dt>
            <dd className="m-0 font-sans text-xl font-semibold tabular-nums text-richBlack">{paid}</dd>
          </div>
          <div>
            <dt className="text-small text-midGray">{words.extraUntil}</dt>
            <dd className="m-0 font-sans text-xl font-semibold tabular-nums text-richBlack">{extra}</dd>
          </div>
        </dl>
        <p className="m-0 text-small text-midGray">
          {preview.extendsCurrent ? words.startsAfterPaid : words.startsToday}
        </p>
        {warning === '' ? null : <p className="m-0 text-small font-medium text-warning">{warning}</p>}
        <PeriodBar
          nowMs={nowMs}
          segments={segments}
          summary={words.summary.replace('{paid}', paid).replace('{extra}', extra)}
          legend={[
            { id: 'today', kind: 'today', label: words.today, value: formatDhakaDay(nowMs, monthNames) },
            ...(preview.extendsCurrent
              ? [{ id: 'already', kind: 'paid' as const, label: words.alreadyPaid, value: formatDhakaDay(preview.startMs, monthNames) }]
              : []),
            { id: 'new', kind: 'new', label: words.newDays, value: paid },
            { id: 'extra', kind: 'extra', label: words.extraTime, value: extra },
          ]}
        />
      </>
    );
  }

  return (
    <div ref={rootRef} className="grid gap-3 rounded-xl bg-canvas p-4">
      <p className="admin-eyebrow m-0">{words.title}</p>
      <div className="grid gap-3" aria-live="polite">
        {body}
      </div>
      <p className="m-0 text-small text-midGray">{words.finePrint}</p>
    </div>
  );
}
