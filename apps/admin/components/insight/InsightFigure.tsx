import Icon, { type IconName } from '../ui/Icon';

// A headline COUNT on an insight page that is not in the metric manifest
// (a total the page sums from a series it already shows). It looks like a
// MetricTile but is deliberately not one: a manifest figure must go through
// MetricTile, and this component has no money mode at all.
//
// Every word arrives translated. `isHidden` prints the lock and the fixed
// "Hidden for privacy" words the page passes; the page chooses `note` by the
// same boolean, so nothing here can say why in more detail than the page.

interface InsightFigureProps {
  label: string;
  /** The final figure as text: a formatted count or the em dash. */
  value: string;
  note: string;
  icon: IconName;
  isHidden: boolean;
  /** The translated "Hidden for privacy". */
  hiddenText: string;
}

export default function InsightFigure({ label, value, note, icon, isHidden, hiddenText }: InsightFigureProps) {
  return (
    <div className="admin-metric">
      <div className="admin-metric-main" data-icon="on">
        <span className="admin-icon-square">
          <Icon name={icon} />
        </span>
        <p className="admin-metric-caption text-sm text-midGray">{label}</p>
        <p className="admin-metric-value tabular-nums font-sans">{value}</p>
        {isHidden ? (
          <p className="admin-metric-hidden">
            <Icon name="lock" size={16} />
            {hiddenText}
          </p>
        ) : null}
        <p className="admin-metric-note">{note}</p>
      </div>
    </div>
  );
}
