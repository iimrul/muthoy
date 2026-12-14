// A tinted note inside the flow of a page or a card: something the reader
// should know (info), check (attention), fix (problem) or be reassured by
// (success). Flat on purpose — it is not a card, so it may sit inside one.
//
// It announces nothing by default. Pass `role="alert"` only for a message
// that reports a failure the reader must act on, and `role="status"` for the
// result of something that just happened: the route contract test forbids an
// alert on a page that loaded normally.

import type { ReactNode } from 'react';
import type { Tone } from '../../lib/adminPresentation';
import Icon, { type IconName } from './Icon';
import { isPresent } from './present';

/** The badge tones, plus `success` as another name for `good`. */
export type CalloutTone = Tone | 'success';

const TONE_ICONS: Readonly<Record<Tone, IconName>> = {
  info: 'info',
  attention: 'alert',
  problem: 'alert',
  good: 'check',
  neutral: 'info',
};

interface CalloutProps {
  children?: ReactNode;
  tone?: CalloutTone;
  /** A short bold first line. */
  title?: ReactNode;
  /** A different icon, when one fits the message better (for example `lock`). */
  icon?: IconName;
  role?: 'alert' | 'status';
}

export default function Callout({ children, tone = 'info', title, icon, role }: CalloutProps) {
  const key: Tone = tone === 'success' ? 'good' : tone;

  return (
    <div className="admin-callout" data-tone={key} role={role}>
      <Icon name={icon ?? TONE_ICONS[key]} />
      <div className="admin-callout-body">
        {isPresent(title) ? <p className="admin-callout-title">{title}</p> : null}
        {isPresent(children) ? <div className="admin-callout-text">{children}</div> : null}
      </div>
    </div>
  );
}
