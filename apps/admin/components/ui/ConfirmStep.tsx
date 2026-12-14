// A two-step confirmation with no JavaScript, built on <details>.
//
// Step one is a button that only OPENS the panel. The panel says what will
// happen, and holds the real form — the caller's own <form> with its own
// submit button — so nothing is sent until the second, deliberate click. The
// first button turns into "Cancel" while the panel is open.
//
//   <ConfirmStep label={t('Cancel subscription')} tone="danger" t={t}
//                consequence={t('The pharmacy keeps access until the paid period ends.')}>
//     <form method="post" action={…}> … <button type="submit" …>…</button></form>
//   </ConfirmStep>
//
// It changes nothing about the form route: the post, the redirect and the
// server-side checks are exactly what they were.

import type { ReactNode } from 'react';
import { ENGLISH, type Translate } from '../../i18n/translate';
import Icon from './Icon';

interface ConfirmStepProps {
  /** The first-step button, already translated: the action in two or three words. */
  label: string;
  /** What will happen, in one plain sentence. Shown before the real button. */
  consequence: ReactNode;
  /** The real form, with its own submit button. */
  children: ReactNode;
  /** `danger` for something that removes or ends; `primary` otherwise. */
  tone?: 'primary' | 'danger';
  t?: Translate;
}

export default function ConfirmStep({
  label,
  consequence,
  children,
  tone = 'primary',
  t = ENGLISH,
}: ConfirmStepProps) {
  return (
    <details className="admin-confirm" data-tone={tone}>
      <summary className="admin-button" data-variant={tone === 'danger' ? 'danger' : 'secondary'}>
        <span className="admin-confirm-ask">{label}</span>
        <span className="admin-confirm-cancel">{t('Cancel')}</span>
      </summary>
      <div className="admin-confirm-panel">
        <p className="admin-confirm-text">
          <Icon name={tone === 'danger' ? 'alert' : 'info'} />
          <span>{consequence}</span>
        </p>
        {children}
      </div>
    </details>
  );
}
