// Things that happened, in order, down a line: who did what and when. Used
// for an activity log, a subscription's history, or the steps of a preview
// (today -> plan ends -> extra time ends).
//
// Each entry has a coloured dot WITH an icon (never colour alone), a short
// title, an optional time and an optional line of detail. Times are passed in
// already formatted, from the page's single clock.

import type { ReactNode } from 'react';
import type { Tone } from '../../lib/adminPresentation';
import Icon, { type IconName } from './Icon';
import { isPresent } from './present';

export interface TimelineItem {
  /** Unique within the list; used as the React key. */
  id: string;
  title: ReactNode;
  /** When, already formatted: "8 Dec 2026, 3:05 pm" or "2 hr ago". */
  time?: ReactNode;
  /** One line of detail under the title. */
  body?: ReactNode;
  tone?: Tone;
  icon?: IconName;
}

const TONE_ICONS: Readonly<Record<Tone, IconName>> = {
  good: 'check',
  attention: 'alert',
  problem: 'x',
  neutral: 'minus',
  info: 'info',
};

interface TimelineProps {
  items: readonly TimelineItem[];
  /** What the list is, for a screen reader: "Activity on this account". */
  label?: string;
}

export default function Timeline({ items, label }: TimelineProps) {
  return (
    <ol className="admin-timeline" aria-label={label}>
      {items.map((item) => {
        const tone: Tone = item.tone ?? 'neutral';
        return (
          <li key={item.id} className="admin-timeline-item">
            <span className="admin-timeline-dot" data-tone={tone}>
              <Icon name={item.icon ?? TONE_ICONS[tone]} size={14} />
            </span>
            <p className="admin-timeline-title">{item.title}</p>
            {isPresent(item.time) ? <p className="admin-timeline-time">{item.time}</p> : null}
            {isPresent(item.body) ? <div className="admin-timeline-body">{item.body}</div> : null}
          </li>
        );
      })}
    </ol>
  );
}
