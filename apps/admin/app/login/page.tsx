// W4-06 — the login form. One of the two paths exempt from the session gate,
// and safe to be: it renders no platform data and performs no query. Every
// decision happens in POST /api/admin/session.
//
// The error message is deliberately the same for an unknown username and a
// wrong password, matching the route's byte-identical responses. Telling the
// visitor which one was wrong is a username oracle with a nicer font.
//
// 2026-12-08 redesign: the look only. The same form, the same two fields, the
// same four fixed sentences chosen by the same four address flags. The layout
// draws the brand card around this page; the words go through the translator,
// which reads one display cookie and nothing else.

import Callout from '../../components/ui/Callout';
import Icon from '../../components/ui/Icon';
import { getTranslator } from '../../lib/adminLocale';

export const dynamic = 'force-dynamic';

interface LoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const failed = params.error === 'invalid';
  const signedOut = params.signedOut === '1';
  const signOutUnconfirmed = params.signOutUnconfirmed === '1';
  const signOutUnrecorded = params.signOutUnrecorded === '1';
  const hasNotice = failed || signedOut || signOutUnconfirmed || signOutUnrecorded;

  const { t } = await getTranslator();

  return (
    <>
      <h1>{t('Sign in')}</h1>
      <p className="admin-login-lead">{t('Enter your username and password to continue.')}</p>

      {hasNotice ? (
        <div className="admin-login-notes">
          {failed ? (
            <Callout tone="problem" role="alert">
              {t('Those credentials were not accepted.')}
            </Callout>
          ) : null}
          {signedOut ? (
            <Callout tone="success" role="status">
              {t('You have been signed out.')}
            </Callout>
          ) : null}
          {signOutUnconfirmed ? (
            <Callout tone="problem" role="alert">
              {t('The browser cookie was cleared, but server sign-out could not be confirmed. Ask another administrator to revoke your sessions.')}
            </Callout>
          ) : null}
          {signOutUnrecorded ? (
            <Callout tone="problem" role="alert">
              {t('You have been signed out, but the audit log could not record it. The server log holds the record. You do not need to retry sign-out.')}
            </Callout>
          ) : null}
        </div>
      ) : null}

      <form method="post" action="/api/admin/session" className="admin-form admin-login-form">
        <label className="admin-field">
          <span className="admin-field-label">{t('Username')}</span>
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={256}
          />
        </label>
        <label className="admin-field">
          <span className="admin-field-label">{t('Password')}</span>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={256}
          />
        </label>
        <button type="submit" className="admin-button" data-block="on">
          <Icon name="key" size={18} />
          {t('Sign in')}
        </button>
      </form>

      <p className="admin-login-foot">
        <Icon name="lock" size={16} />
        {t('For the Muthoy team only.')}
      </p>
    </>
  );
}
