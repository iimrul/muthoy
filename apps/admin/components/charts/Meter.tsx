// How far along something is: one thin track, one fill. Server-rendered.
//
//   <Meter value={used} max={limit} label={t('{used} of {limit} days used', { used, limit })} />
//
// It sits AFTER a figure (in a tile's `after` slot, or under a row's text) and
// never replaces the number: the label states the same thing in words.
//
// A zero or missing maximum draws an empty track, never a broken width. NEVER
// use a meter for a figure that is hidden for privacy: "3 of the 5 needed"
// would publish the hidden count.

import { meterFraction, percentWidth, type MaybeNumber } from '../../lib/adminChartGeometry';
import type { Tone } from '../../lib/adminPresentation';

interface MeterProps {
  value: MaybeNumber;
  max: MaybeNumber;
  /** What the meter shows, in words, already translated. Read out as its value. */
  label: string;
  /** The fill colour. Brand green unless the state needs attention. */
  tone?: Tone;
}

export default function Meter({ value, max, label, tone }: MeterProps) {
  const fraction = meterFraction(value, max);

  return (
    <div
      className="admin-meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(fraction * 100)}
      aria-valuetext={label}
    >
      <span
        className="admin-meter-fill admin-grow-x"
        data-tone={tone}
        style={{ width: percentWidth(fraction) }}
      />
    </div>
  );
}
