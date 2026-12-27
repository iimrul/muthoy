// One white card: one idea. A title, optionally one line of explanation and
// one action, then the body.
//
// Never put a Card inside a Card. For a tinted block inside a card use
// Callout; for a table inside a card pass `flush`, which lets the table run to
// the card's edges under the heading.

import type { ReactNode } from 'react';
import type { Tone } from '../../lib/adminPresentation';
import Icon, { type IconName } from './Icon';
import { isPresent } from './present';

interface CardProps {
  children: ReactNode;
  /** The card's heading. Omit only for a card that is a single obvious thing. */
  title?: ReactNode;
  /** One plain helper sentence under the title. */
  description?: ReactNode;
  /** A link or button at the top right. */
  action?: ReactNode;
  /** A tinted icon square before the title. */
  icon?: IconName;
  /** The colour of the icon square. Brand green when omitted. */
  tone?: Tone;
  /** An id for the heading; the card is then announced by its title. */
  id?: string;
  /** Heading level, so the page outline stays in order. h2 by default. */
  level?: 2 | 3;
  /** No padding around the body: for a table or a map that fills the card. */
  flush?: boolean;
  /** Lifts on hover. Only for a card that is, or contains, one clear link. */
  interactive?: boolean;
}

export default function Card({
  children,
  title,
  description,
  action,
  icon,
  tone,
  id,
  level = 2,
  flush = false,
  interactive = false,
}: CardProps) {
  const Heading = level === 3 ? 'h3' : 'h2';
  const hasHead =
    isPresent(title) || isPresent(description) || isPresent(action) || icon !== undefined;

  return (
    <section
      className={interactive ? 'admin-card admin-lift' : 'admin-card'}
      data-flush={flush ? 'on' : undefined}
      aria-labelledby={id !== undefined && isPresent(title) ? id : undefined}
    >
      {hasHead ? (
        <header className="admin-card-head">
          {icon === undefined ? null : (
            <span className="admin-icon-square" data-tone={tone}>
              <Icon name={icon} />
            </span>
          )}
          <div className="admin-card-heading">
            {isPresent(title) ? (
              <Heading id={id} className="admin-card-title">
                {title}
              </Heading>
            ) : null}
            {isPresent(description) ? <p className="admin-card-sub">{description}</p> : null}
          </div>
          {isPresent(action) ? <div className="admin-card-action">{action}</div> : null}
        </header>
      ) : null}
      <div className="admin-card-body">{children}</div>
    </section>
  );
}
