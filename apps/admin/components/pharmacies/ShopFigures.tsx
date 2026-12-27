// The first, lifted row of the pharmacy page: the four facts that matter at a
// glance. None of them is a manifest metric and none is money, so the tiles
// carry their own captions (like StatCard) and every figure is in the sans
// font with tabular digits (CLAUDE.md rule 6).
//
// The sales figure is a COUNT of today's sales and nothing else. Per-pharmacy
// money was removed by Founder Decision 1 (2026-10-30) and must not return
// here under any label.

import type { ReactNode } from 'react';
import { formatNumber } from '@muthoy/utils';
import type { Translate } from '../../i18n/translate';
import { caseCounts, daysUntil, planEndState } from '../../lib/adminPharmacyPresentation';
import { formatHumanDate, type Tone } from '../../lib/adminPresentation';
import Meter from '../charts/Meter';
import Icon, { type IconName } from '../ui/Icon';

interface ShopFigureProps {
  icon: IconName;
  caption: string;
  value: string;
  note: string;
  tone?: Tone;
  after?: ReactNode;
}

function ShopFigure({ icon, caption, value, note, tone, after }: ShopFigureProps) {
  return (
    <div className="admin-metric">
      <div className="admin-metric-main" data-icon="on">
        <span className="admin-icon-square" data-tone={tone}>
          <Icon name={icon} />
        </span>
        <p className="admin-metric-caption text-sm text-midGray">{caption}</p>
        <p className="admin-metric-value tabular-nums font-sans">{value}</p>
        {after === undefined ? null : <div className="admin-metric-after">{after}</div>}
        <p className="admin-metric-note">{note}</p>
      </div>
    </div>
  );
}

/** The sentence under "Plan works until", chosen only by the day count. */
function planEndNote(days: number | null, t: Translate): string {
  const state = planEndState(days);
  if (state === 'unknown' || days === null) return t('No end date is recorded.');
  if (state === 'ended') return t('Ended {count} days ago.', { count: formatNumber(-days) });
  if (state === 'today') return t('Ends today.');
  return t('{count} days left.', { count: formatNumber(days) });
}

interface ShopFiguresProps {
  accessEndsAt: string | null;
  activeStaffCount: number;
  saleCountToday: number;
  cases: readonly { isOpen: boolean }[];
  nowMs: number;
  t: Translate;
}

export default function ShopFigures({
  accessEndsAt,
  activeStaffCount,
  saleCountToday,
  cases,
  nowMs,
  t,
}: ShopFiguresProps) {
  const days = daysUntil(accessEndsAt, nowMs);
  const endState = planEndState(days);
  const endTone: Tone = endState === 'ended' ? 'problem' : endState === 'today' || endState === 'soon' ? 'attention' : 'good';
  const counts = caseCounts(cases);

  return (
    <div className="admin-tiles">
      <ShopFigure
        icon="calendar"
        caption={t('Plan works until')}
        value={formatHumanDate(accessEndsAt, t)}
        note={planEndNote(days, t)}
        tone={accessEndsAt === null ? 'neutral' : endTone}
      />
      <ShopFigure
        icon="users"
        caption={t('Active staff')}
        value={formatNumber(activeStaffCount)}
        note={t('People who can use the app now.')}
      />
      <ShopFigure
        icon="receipt"
        caption={t('Sales today')}
        value={formatNumber(saleCountToday)}
        note={t('How many sales, not the taka amount.')}
      />
      <ShopFigure
        icon="life-buoy"
        caption={t('Open support cases')}
        value={formatNumber(counts.open)}
        tone={counts.open > 0 ? 'attention' : undefined}
        note={
          counts.total === 0
            ? t('No problem has been reported.')
            : t('{done} of {total} cases are finished.', {
                done: formatNumber(counts.done),
                total: formatNumber(counts.total),
              })
        }
        after={
          counts.total === 0 ? undefined : (
            <Meter
              value={counts.done}
              max={counts.total}
              label={t('{done} of {total} cases are finished.', {
                done: formatNumber(counts.done),
                total: formatNumber(counts.total),
              })}
            />
          )
        }
      />
    </div>
  );
}
