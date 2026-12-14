// The four lifted figures at the top of the support page (redesign
// 2026-12-14): how many cases are open, waiting, resolved and closed. Each one
// is a link to the list filtered to exactly that status, so a figure is never
// a dead end.
//
// These are queue counts, not platform figures, so they are not entries in the
// metric manifest. The markup follows the kit's tile classes; the caption is a
// plain translated word.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import type { Tone } from '../../lib/adminPresentation';
import { supportStatusWord } from '../../lib/adminSupportPresentation';
import { formatCount } from '../../lib/adminViews';
import Icon, { type IconName } from '../ui/Icon';

interface SupportTilesProps {
  byStatus: Readonly<Record<string, number>>;
  /** True when a search or status filter narrows the list the counts are taken from. */
  isFiltered: boolean;
  t: Translate;
}

interface TileSpec {
  status: string;
  icon: IconName;
  tone: Tone;
  note: string;
}

export default function SupportTiles({ byStatus, isFiltered, t }: SupportTilesProps) {
  const tiles: readonly TileSpec[] = [
    { status: 'open', icon: 'life-buoy', tone: 'attention', note: t('Still needs work.') },
    { status: 'pending', icon: 'clock', tone: 'info', note: t('Waiting for an answer.') },
    { status: 'resolved', icon: 'check', tone: 'good', note: t('Fixed, not yet closed.') },
    { status: 'closed', icon: 'minus', tone: 'neutral', note: t('Finished.') },
  ];

  return (
    <div className="admin-group">
      <div className="admin-tiles">
        {tiles.map((tile) => (
          <div key={tile.status} className="admin-metric">
            <Link
              href={'/support?status=' + tile.status}
              className="admin-metric-main"
              data-icon="on"
              data-linked="on"
            >
              <span className="admin-icon-square" data-tone={tile.tone}>
                <Icon name={tile.icon} />
              </span>
              <p className="admin-metric-caption text-sm text-midGray">
                {supportStatusWord(tile.status, t).text}
              </p>
              <p className="admin-metric-value tabular-nums font-sans">
                {formatCount(byStatus[tile.status] ?? 0)}
              </p>
              <p className="admin-metric-note">{tile.note}</p>
              <Icon name="arrow-right" size={16} className="admin-metric-arrow" />
            </Link>
          </div>
        ))}
      </div>
      {isFiltered ? (
        <div className="admin-footnote">
          <p>
            <Icon name="filter" />
            {t('These counts cover the filtered list only.')}
          </p>
        </div>
      ) : null}
    </div>
  );
}
