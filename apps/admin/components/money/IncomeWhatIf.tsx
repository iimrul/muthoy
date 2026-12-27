'use client';

// The subscription-income what-if: a slider and a number box for "how many
// more owners pay", and the illustrated monthly and yearly figures.
//
// PRESENTATIONAL ONLY. Every figure arrives already computed and formatted by
// the server (components/money/IncomeWhatIfCard.tsx, from
// lib/adminIncomePresentation.ts), one entry per slider position, so this file
// does no money arithmetic and formats no money: it picks an entry by index.
// The numbers in `monthlyPaisa` only size the comparison bars. Nothing is
// stored or sent anywhere; the choice lives in this component's state alone.
//
// The number box keeps its own TEXT. Clearing it to type a new number leaves
// the figures where they were; they move only once the text reads as a
// number, and leaving the box puts the chosen number back into it.
//
// CLAUDE.md rule 6: only the two taka figures are in the money face. The owner
// count on the bar is a plain number, in tabular figures of the text face.

import { useId, useState, type ChangeEvent } from 'react';
import { clampIndex, typedIndex, whatIfLead } from '../../lib/adminIncomePresentation';

interface IncomeWhatIfProps {
  /** Formatted monthly figure for 0, 1, 2 … extra owners. */
  monthly: readonly string[];
  /** Formatted yearly figure, same positions. */
  yearly: readonly string[];
  /** The monthly figure in paisa, same positions; only sizes the bars. */
  monthlyPaisa: readonly number[];
  sliderLabel: string;
  inputLabel: string;
  /** The first bar's name. */
  todayLabel: string;
  monthlyLabel: string;
  yearlyLabel: string;
  /** The sentence before the figures with no extra owner. Already translated. */
  leadToday: string;
  /** The same with exactly one extra owner. */
  leadOne: string;
  /** The same with more, holding `{count}` where the chosen number goes. */
  leadMany: string;
}

function barScale(value: number | undefined, largest: number | undefined): number {
  if (value === undefined || largest === undefined || largest <= 0) return 0;
  return Math.max(0, Math.min(1, value / largest));
}

export default function IncomeWhatIf({
  monthly,
  yearly,
  monthlyPaisa,
  sliderLabel,
  inputLabel,
  todayLabel,
  monthlyLabel,
  yearlyLabel,
  leadToday,
  leadOne,
  leadMany,
}: IncomeWhatIfProps) {
  const id = useId();
  const last = Math.max(0, monthly.length - 1);
  const [more, setMore] = useState(0);
  const [typed, setTyped] = useState('0');

  function chooseOnSlider(event: ChangeEvent<HTMLInputElement>): void {
    const next = clampIndex(event.target.value, last);
    setMore(next);
    setTyped(String(next));
  }

  function chooseByTyping(event: ChangeEvent<HTMLInputElement>): void {
    const text = event.target.value;
    setTyped(text);
    const next = typedIndex(text, last);
    if (next !== null) setMore(next);
  }

  function settleTyped(): void {
    setTyped(String(more));
  }

  const chosen = monthlyPaisa[more];
  const today = monthlyPaisa[0];
  const lead = whatIfLead(more, { today: leadToday, one: leadOne, many: leadMany });

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="admin-field" htmlFor={id + '-range'}>
          <span>{sliderLabel}</span>
          <input
            id={id + '-range'}
            type="range"
            min={0}
            max={last}
            step={1}
            value={more}
            onChange={chooseOnSlider}
            className="h-11 w-full accent-brand-green"
          />
        </label>
        <label className="admin-field" htmlFor={id + '-number'}>
          <span>{inputLabel}</span>
          <input
            id={id + '-number'}
            type="number"
            inputMode="numeric"
            min={0}
            max={last}
            step={1}
            value={typed}
            onChange={chooseByTyping}
            onBlur={settleTyped}
            className="w-28 tabular-nums"
          />
        </label>
      </div>

      <output htmlFor={id + '-range ' + id + '-number'} aria-live="polite" className="grid gap-4">
        <span className="text-sm font-semibold text-richBlack">{lead}</span>
        <span className="grid gap-4 sm:grid-cols-2">
          <span className="grid gap-1 rounded-xl border border-black/10 p-4">
            <span className="admin-eyebrow">{monthlyLabel}</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-richBlack">
              {monthly[more] ?? ''}
            </span>
          </span>
          <span className="grid gap-1 rounded-xl border border-black/10 p-4">
            <span className="admin-eyebrow">{yearlyLabel}</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-richBlack">
              {yearly[more] ?? ''}
            </span>
          </span>
        </span>
      </output>

      <div className="grid gap-2" aria-hidden="true">
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3 text-sm text-midGray">
          <span>{todayLabel}</span>
          <span className="h-3 overflow-hidden rounded-full bg-brand-softGreen">
            <span
              className="block h-full origin-left rounded-full bg-axis transition-transform duration-300"
              style={{ transform: 'scaleX(' + barScale(today, chosen) + ')' }}
            />
          </span>
        </div>
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3 text-sm text-midGray">
          <span className="tabular-nums">+{more}</span>
          <span className="h-3 overflow-hidden rounded-full bg-brand-softGreen">
            <span
              className="block h-full origin-left rounded-full bg-brand-green transition-transform duration-300"
              style={{ transform: 'scaleX(' + barScale(chosen, chosen) + ')' }}
            />
          </span>
        </div>
      </div>
    </div>
  );
}
