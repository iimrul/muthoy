// "Nothing here", said kindly: a small drawing, one sentence that says WHAT is
// absent and WHY, and — where there is one — the next step.
//
// `role="status"`, so a screen reader is told the list came back empty. The
// sentence always gives the reason: "No pharmacies match this search" means
// something different from "No pharmacy has registered yet", and only one of
// those is a reason to go looking for a problem.
//
// The drawings are inline SVG in the brand's line style. They are decoration
// (`aria-hidden`); the sentence carries the meaning.

import type { ReactNode } from 'react';
import { isPresent } from './present';

export type EmptyIllustration = 'empty' | 'search' | 'clear' | 'locked' | 'chart' | 'none';

function Illustration({ kind }: { kind: Exclude<EmptyIllustration, 'none'> }) {
  return (
    <svg viewBox="0 0 120 88" aria-hidden="true" focusable="false" className="admin-empty-art">
      <rect x="14" y="12" width="92" height="64" rx="18" className="admin-art-soft" />
      {kind === 'empty' ? (
        <>
          <path
            className="admin-art-fill"
            d="M36 46l8-18h32l8 18v14a4 4 0 0 1-4 4H40a4 4 0 0 1-4-4z"
          />
          <path
            className="admin-art-line"
            d="M36 46h14a4 4 0 0 1 4 4 6 6 0 0 0 12 0 4 4 0 0 1 4-4h14"
          />
        </>
      ) : null}
      {kind === 'search' ? (
        <>
          <path className="admin-art-faint" d="M28 32h30M28 44h20M28 56h26" />
          <circle className="admin-art-fill" cx="74" cy="42" r="14" />
          <path className="admin-art-line" d="M84.5 52.5l9.5 9.5" />
        </>
      ) : null}
      {kind === 'clear' ? (
        <>
          <circle className="admin-art-fill" cx="60" cy="44" r="19" />
          <path className="admin-art-line" d="M51.5 44.5l6 6 11.5-12.5" />
          <path className="admin-art-line" d="M94 20v8M90 24h8" />
          <path className="admin-art-faint" d="M25 54v6M22 57h6" />
        </>
      ) : null}
      {kind === 'locked' ? (
        <>
          <path className="admin-art-line" d="M50 40v-7a10 10 0 0 1 20 0v7" />
          <rect className="admin-art-fill" x="43" y="40" width="34" height="26" rx="6" />
          <path className="admin-art-line" d="M60 50v6" />
        </>
      ) : null}
      {kind === 'chart' ? (
        <>
          <path className="admin-art-faint" d="M32 24v40h58" />
          <rect className="admin-art-fill" x="42" y="50" width="10" height="14" rx="2" />
          <rect className="admin-art-fill" x="58" y="40" width="10" height="24" rx="2" />
          <rect className="admin-art-fill" x="74" y="54" width="10" height="10" rx="2" />
        </>
      ) : null}
    </svg>
  );
}

interface EmptyStateProps {
  /** What is absent, and why. One plain sentence. */
  message: ReactNode;
  /** An optional short headline above the sentence. */
  title?: ReactNode;
  /** Which drawing. `none` for a small empty spot inside a busy card. */
  illustration?: EmptyIllustration;
  /** The next step: usually one link or button. */
  action?: ReactNode;
  /** Anything else to show under the sentence. */
  children?: ReactNode;
}

export default function EmptyState({
  message,
  title,
  illustration = 'empty',
  action,
  children,
}: EmptyStateProps) {
  return (
    <div role="status" className="admin-empty" data-art={illustration === 'none' ? 'off' : 'on'}>
      {illustration === 'none' ? null : <Illustration kind={illustration} />}
      {isPresent(title) ? <p className="admin-empty-title">{title}</p> : null}
      <p className={isPresent(title) ? 'admin-empty-text' : 'admin-empty-lead'}>{message}</p>
      {isPresent(children) ? <div className="admin-empty-text">{children}</div> : null}
      {isPresent(action) ? <div className="admin-empty-action">{action}</div> : null}
    </div>
  );
}
