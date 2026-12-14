// What a page shows instead of its content when it could not be opened or
// loaded: a short headline, the plain sentence, and the next step.
//
// The sentence itself is never written here. It arrives already made safe by
// `toDisplayMessage` (lib/errors.ts) or as a page's own fixed message, and this
// component only recognises WHICH fixed sentence it was handed, to choose a
// headline and to offer "Sign in" when the session has ended.
//
// `role="alert"`: a screen reader hears it at once, and the route contract
// test tells a refused page from an empty one by exactly this role.

import Link from 'next/link';
import { ENGLISH, translatorLocale, type Translate } from '../i18n/translate';
import { errorKind, errorTitle, type ErrorKind } from '../lib/adminPresentation';
import Icon, { type IconName } from './ui/Icon';

interface ErrorNoticeProps {
  message: string;
  /** The page's translator. Without it the notice is in English. */
  t?: Translate;
}

const KIND_ICONS: Readonly<Record<ErrorKind, IconName>> = {
  'session-ended': 'lock',
  forbidden: 'lock',
  'not-configured': 'settings',
  data: 'alert',
  unexpected: 'alert',
  custom: 'alert',
};

interface NextStepProps {
  kind: ErrorKind;
  t: Translate;
}

/** The one thing to do next. Exactly one button: a choice here is clutter. */
function NextStep({ kind, t }: NextStepProps) {
  if (kind === 'session-ended') {
    // A plain <a>, not <Link>: signing in must be a FULL page load, so the
    // layout reads the session again and draws the matching shell.
    return (
      <a href="/login" className="admin-button">
        <Icon name="key" size={18} />
        {t('Sign in')}
      </a>
    );
  }
  if (kind === 'forbidden') {
    // Asking again would be refused again: offer the way out instead. Every
    // role may open the dashboard.
    return (
      <Link href="/" className="admin-button" data-variant="secondary">
        {t('Go to the dashboard')}
      </Link>
    );
  }
  // An empty href is this same address again, filters included, and a full
  // load: the page is rendered afresh on the server.
  return (
    <a href="" className="admin-button" data-variant="secondary">
      <Icon name="refresh" size={18} />
      {t('Try again')}
    </a>
  );
}

export default function ErrorNotice({ message, t = ENGLISH }: ErrorNoticeProps) {
  const kind = errorKind(message);
  const title = errorTitle(kind);
  const sentence = t(message);
  // A page's own message with no Bengali entry comes back in English: it is
  // then marked as English, so a screen reader pronounces it as such.
  const isUntranslated = translatorLocale(t) === 'bn' && sentence === message;

  return (
    <div role="alert" className="admin-notice">
      <span className="admin-icon-square" data-tone="problem">
        <Icon name={KIND_ICONS[kind]} />
      </span>
      <div className="admin-notice-body">
        {title === null ? null : <p className="admin-notice-title">{t(title)}</p>}
        <p className="admin-notice-text" lang={isUntranslated ? 'en' : undefined}>
          {sentence}
        </p>
        <div className="admin-notice-actions">
          <NextStep kind={kind} t={t} />
        </div>
      </div>
    </div>
  );
}
