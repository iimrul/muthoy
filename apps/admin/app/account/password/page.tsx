import Link from 'next/link';
import ErrorNotice from '../../../components/ErrorNotice';
import Callout from '../../../components/ui/Callout';
import Card from '../../../components/ui/Card';
import Icon from '../../../components/ui/Icon';
import PageHero from '../../../components/ui/PageHero';
import type { Translate } from '../../../i18n/translate';
import { ADMIN_ACCOUNT_PATHS } from '../../../lib/adminAccountRules';
import { requireSignedInAdmin, type AdminSessionContext } from '../../../lib/adminAuthz';
import { getTranslator } from '../../../lib/adminLocale';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  isPasswordProblem,
  passwordProblemSentence,
} from '../../../lib/adminPasswordRules';
import { toDisplayMessage } from '../../../lib/errors';

// Migration 50 (founder 2026-12-15) — "Change password", for every signed-in
// admin.
//
// THE GATE IS THE SESSION, NOT A PERMISSION. Any signed-in admin may open this
// page, including a panel-made account that must still choose its own
// password: that account can open nothing else (the middleware sends every
// other page here, and lib/adminAuthz.ts grants it no permission at all).
// The page reads nothing but the session.
//
//   - An admin set on the server is told where the password lives. The panel
//     cannot change it, and offers no form.
//   - A panel-made account gets the form. It posts to
//     /api/admin/accounts/password (lib/adminAccountRoutes.ts), which checks
//     the Origin, the rules and the current password, and on success ends
//     every session and asks for a fresh sign-in. A refusal comes back here as
//     `?problem=<code>`: only a rule's name, never a password.

export const dynamic = 'force-dynamic';

/** The page's own refusal codes; the rule codes are lib/adminPasswordRules.ts's. */
function problemSentence(code: unknown, t: Translate): string | null {
  if (typeof code !== 'string') return null;
  if (isPasswordProblem(code)) return passwordProblemSentence(code, t);
  if (code === 'wrong_current') return t('The current password is not right.');
  if (code === 'throttled') return t('Too many wrong tries. Wait a few minutes, then try again.');
  if (code === 'environment_account') {
    return t('Your password is set on the server. Ask the person who runs the server to change it.');
  }
  if (code === 'bad_request') return t('Fill in all three boxes, then try again.');
  if (code === 'failed') return t('The password was not changed. Try again shortly.');
  return null;
}

function PasswordField({ name, label, autoComplete, hint, isNew }: {
  name: string;
  label: string;
  autoComplete: 'current-password' | 'new-password';
  hint?: string;
  isNew: boolean;
}) {
  return (
    <label className="admin-field">
      <span>{label}</span>
      <input
        name={name}
        type="password"
        autoComplete={autoComplete}
        required
        minLength={isNew ? MIN_PASSWORD_LENGTH : undefined}
        maxLength={isNew ? MAX_PASSWORD_LENGTH : 256}
      />
      {hint === undefined ? null : <span className="admin-field-hint">{hint}</span>}
    </label>
  );
}

function PasswordForm({ session, t }: { session: AdminSessionContext; t: Translate }) {
  return (
    <Card
      icon="key"
      title={t('Choose a new password')}
      description={t('At least {count} characters. Do not use your username.', { count: MIN_PASSWORD_LENGTH })}
    >
      <form method="post" action={ADMIN_ACCOUNT_PATHS.changePassword} className="admin-form max-w-md">
        {/* For password managers: which account this password belongs to. Never read by the route. */}
        <input type="text" name="username" value={session.username} autoComplete="username" readOnly hidden />
        <PasswordField
          name="currentPassword"
          label={t('Current password')}
          autoComplete="current-password"
          hint={session.mustChangePassword ? t('The one-time password you were given.') : undefined}
          isNew={false}
        />
        <PasswordField name="newPassword" label={t('New password')} autoComplete="new-password" isNew />
        <PasswordField name="confirmPassword" label={t('New password again')} autoComplete="new-password" isNew />
        <div>
          <button type="submit" className="admin-button" data-variant="primary">
            <Icon name="key" />
            {t('Change password')}
          </button>
        </div>
      </form>
      <p className="m-0 mt-4 text-sm text-midGray">
        {t('After the change you are signed out everywhere, and you sign in again with the new password.')}
      </p>
    </Card>
  );
}

interface PasswordPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PasswordPage({ searchParams }: PasswordPageProps) {
  let session: AdminSessionContext;
  try {
    session = await requireSignedInAdmin();
  } catch (error: unknown) {
    console.error('[admin] password page denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { t } = await getTranslator();
  const problem = problemSentence((await searchParams).problem, t);
  const isPanelAccount = session.kind === 'db';

  return (
    <>
      <PageHero eyebrow={t('Your account')} title={t('Change password')} />
      <div className="admin-stack">
        {problem === null ? null : (
          <Callout tone="problem" role="alert">
            {problem}
          </Callout>
        )}

        {isPanelAccount && session.mustChangePassword ? (
          <Callout tone="attention" icon="key" title={t('Choose your own password first.')}>
            {t('You signed in with a one-time password. Choose your own password to go on.')}
          </Callout>
        ) : null}

        {isPanelAccount ? (
          <PasswordForm session={session} t={t} />
        ) : (
          <Callout tone="info" icon="lock">
            {t('Your password is set on the server. Ask the person who runs the server to change it.')}
          </Callout>
        )}

        {session.mustChangePassword ? null : (
          <p className="m-0">
            <Link href="/" prefetch={false} className="admin-link">
              {t('Go to the dashboard')}
            </Link>
          </p>
        )}
      </div>
    </>
  );
}
