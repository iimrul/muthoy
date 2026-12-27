// What just happened, said plainly at the top of the page after a form post:
// "Trial extended to 20 Dec 2026." or "Nothing was changed."
//
// A form route answers with a redirect carrying a flag in the URL; the page
// reads the flag and renders one of these. A failure is `role="alert"`,
// everything else `role="status"`, so a screen reader hears the result too.
// Render it ONLY when a flag is present: the route contract test forbids an
// alert on a page that simply loaded.

import type { ReactNode } from 'react';
import type { Tone } from '../../lib/adminPresentation';
import Icon, { type IconName } from './Icon';
import { isPresent } from './present';

type OutcomeTone = Exclude<Tone, 'neutral'> | 'success';

const TONE_ICONS: Readonly<Record<Exclude<Tone, 'neutral'>, IconName>> = {
  good: 'check',
  problem: 'alert',
  attention: 'alert',
  info: 'info',
};

interface OutcomeBannerProps {
  /** `success` (or `good`) for done, `problem` for failed, `attention` for done with a caveat. */
  tone: OutcomeTone;
  /** The result in one plain sentence. */
  title: ReactNode;
  /** Optional detail: what to do next, or what was left unchanged. */
  children?: ReactNode;
}

export default function OutcomeBanner({ tone, title, children }: OutcomeBannerProps) {
  const key = tone === 'success' ? 'good' : tone;

  return (
    <div className="admin-outcome" data-tone={key} role={key === 'problem' ? 'alert' : 'status'}>
      <Icon name={TONE_ICONS[key]} />
      <div className="admin-outcome-body">
        <p className="admin-outcome-title">{title}</p>
        {isPresent(children) ? <div className="admin-outcome-text">{children}</div> : null}
      </div>
    </div>
  );
}
