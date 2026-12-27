// Migration 50 (founder 2026-12-15) — admin accounts on /admins: the people
// added from this panel, the admins set on the server, and "Add an admin".
//
// THE PAGE DECIDES WHO MAY SEE THIS (admins.read) AND WHO MAY CHANGE IT
// (admins.write, which only super_admin holds). This file only words it.
// Every change goes through a route that checks the Origin, the session and
// the permission again, and records the action:
//   - change role, turn off / on, sign out everywhere: native form posts,
//     each behind a two-step confirm, like the panel's other write forms;
//   - add an admin and make a new password: the small browser component in
//     ./AdminAccountPasswordTools.tsx, because the one-time password must be
//     shown once and must not travel through an address, a cookie or a
//     redirect.
//
// What is shown of an account is its summary only: the list never reads the
// salt or the hash. The admins set on the server are listed by name and role,
// with no action: they are changed on the server.

import type { Translate } from '../../i18n/translate';
import {
  ADMIN_ACCOUNT_PATHS,
  PANEL_ACCOUNT_ROLES,
  isOneTimePasswordExpired,
  type PanelAccountRole,
} from '../../lib/adminAccountRules';
import type { AdminAccountSummary } from '../../lib/adminAccountStore';
import { avatarInitial } from '../../lib/adminControlPresentation';
import { formatHumanDate, formatRelativeTime, roleLabel } from '../../lib/adminPresentation';
import type { AdminRole } from '../../lib/adminRoles';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import ConfirmStep from '../ui/ConfirmStep';
import Disclosure from '../ui/Disclosure';
import KeyValueList, { type KeyValueItem } from '../ui/KeyValueList';
import StatusBadge from '../ui/StatusBadge';
import {
  AddAdminAccountForm,
  ResetAdminAccountPassword,
  type AccountRoleChoice,
  type OneTimePasswordWords,
} from './AdminAccountPasswordTools';

export interface EnvironmentAdmin {
  username: string;
  role: AdminRole;
}

interface AdminAccountsSectionProps {
  /** The admins in the server settings. Listed, never changed here. */
  environmentAdmins: readonly EnvironmentAdmin[];
  /** The accounts made in this panel, or null when they could not be read. */
  accounts: readonly AdminAccountSummary[] | null;
  /** True only with admins.write. */
  canWrite: boolean;
  /** The page's one clock, for "last signed in" and a one-time password's expiry. */
  nowMs: number;
  /** The two server setting names, from lib/adminIdentity.ts. Fine print only. */
  settingNames: readonly string[];
  fineLang: string | undefined;
  t: Translate;
}

/** One plain line per role: what a person with it can do. */
export function accountRoleDuty(role: PanelAccountRole, t: Translate): string {
  if (role === 'billing') return t('Plans and money pages.');
  if (role === 'support') return t('Pharmacies, their medicine sheets, and support notes.');
  return t('Can only look. Cannot change anything.');
}

/** Every word the browser component shows, translated here, on the server. */
export function oneTimePasswordWords(t: Translate): OneTimePasswordWords {
  const failed = t('Something went wrong. Load the page again to see whether it worked.');
  return {
    passwordFor: t('One-time password for {name}'),
    warning: t('Copy this password now and give it to the person yourself. It will not be shown again. They must choose their own password the first time they sign in.'),
    copy: t('Copy'),
    copied: t('Copied'),
    copyFailed: t('Copy did not work. Select the password and copy it by hand.'),
    done: t('Done'),
    unrecorded: t('The change was made, but it was not written to the activity log.'),
    working: t('Please wait…'),
    problems: {
      failed,
      unreachable: t('The panel could not be reached. Check the connection and try again.'),
      bad_request: t('Check the boxes and try again.'),
      too_large: t('Check the boxes and try again.'),
      invalid_username: t('The username needs 3 to 32 small English letters or numbers, starting with a letter.'),
      invalid_display_name: t('The display name can have at most 80 letters, on one line.'),
      invalid_role: t('Choose one of the three roles.'),
      environment_name: t('That username belongs to an admin set on the server. Choose another one.'),
      username_taken: t('That username is already taken. Choose another one.'),
      creator_name: t('Your own username cannot be saved as the creator. Ask the person who runs the server to add this admin.'),
      not_found: t('That account no longer exists. Load the page again.'),
      signed_out: t('Your session has ended. Sign in again.'),
      forbidden: t('Your role cannot add or change admins.'),
      password_change_required: t('Choose your own password first.'),
      bad_origin: t('This request was refused. Load the page again and try again.'),
    },
  };
}

function AccountFacts({ account, nowMs, t }: { account: AdminAccountSummary; nowMs: number; t: Translate }) {
  const items: KeyValueItem[] = [
    { id: 'role', label: t('Role'), value: t(roleLabel(account.role)) },
    { id: 'can', label: t('Can use'), value: accountRoleDuty(account.role, t) },
    {
      id: 'signed-in',
      label: t('Last sign-in'),
      value: account.lastSignInAt === null
        ? t('Has not signed in yet')
        : formatRelativeTime(account.lastSignInAt, new Date(nowMs), t),
    },
    { id: 'added-by', label: t('Added by'), value: account.createdBy },
    { id: 'added-on', label: t('Added on'), value: formatHumanDate(account.createdAt, t) },
  ];
  return <KeyValueList columns={1} items={items} />;
}

function AccountActions({ account, t }: { account: AdminAccountSummary; t: Translate }) {
  return (
    <div className="mt-4 flex flex-wrap items-start gap-3">
      <ConfirmStep
        label={t('Change role')}
        consequence={t('The new role applies on that person’s next page.')}
        t={t}
      >
        <form method="post" action={ADMIN_ACCOUNT_PATHS.setRole} className="admin-form">
          <input type="hidden" name="username" value={account.username} />
          <label className="admin-field">
            <span>{t('Role')}</span>
            <select name="role" defaultValue={account.role}>
              {PANEL_ACCOUNT_ROLES.map((role) => (
                <option key={role} value={role}>
                  {t(roleLabel(role))}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="admin-button" data-variant="primary">
            {t('Save')}
          </button>
        </form>
      </ConfirmStep>

      <ConfirmStep
        label={account.isActive ? t('Turn off') : t('Turn on')}
        tone={account.isActive ? 'danger' : 'primary'}
        consequence={account.isActive
          ? t('That person is signed out everywhere and cannot sign in. Nothing is deleted.')
          : t('That person can sign in again with their password.')}
        t={t}
      >
        <form method="post" action={ADMIN_ACCOUNT_PATHS.setActive} className="admin-form">
          <input type="hidden" name="username" value={account.username} />
          <input type="hidden" name="isActive" value={account.isActive ? 'false' : 'true'} />
          <button type="submit" className="admin-button" data-variant={account.isActive ? 'danger' : 'primary'}>
            {account.isActive ? t('Yes, turn off') : t('Yes, turn on')}
          </button>
        </form>
      </ConfirmStep>

      <ConfirmStep
        label={t('Sign out everywhere')}
        tone="danger"
        consequence={t('Every device that person is signed in on is signed out now. They can sign in again with their password.')}
        t={t}
      >
        <form method="post" action={ADMIN_ACCOUNT_PATHS.revokeSessions} className="admin-form">
          <input type="hidden" name="username" value={account.username} />
          <button type="submit" className="admin-button" data-variant="danger">
            {t('Yes, sign them out')}
          </button>
        </form>
      </ConfirmStep>

      <ConfirmStep
        label={t('Make a new password')}
        tone="danger"
        consequence={t('The panel makes a new one-time password. The old password stops working, and that person is signed out everywhere.')}
        t={t}
      >
        <ResetAdminAccountPassword
          path={ADMIN_ACCOUNT_PATHS.resetPassword}
          username={account.username}
          confirm={t('Yes, make a new password')}
          words={oneTimePasswordWords(t)}
        />
      </ConfirmStep>
    </div>
  );
}

/**
 * Still on its one-time password: "must choose", or, once the password is
 * older than its lifetime (sign-in then refuses it), "expired".
 */
function PasswordStateBadge({ account, nowMs, t }: { account: AdminAccountSummary; nowMs: number; t: Translate }) {
  if (!account.mustChangePassword) return null;
  return isOneTimePasswordExpired(account, nowMs)
    ? <StatusBadge label={t('Expired: make a new password')} tone="problem" icon="clock" />
    : <StatusBadge label={t('Must choose a new password')} tone="attention" icon="key" />;
}

function AccountRow({ account, canWrite, nowMs, t }: {
  account: AdminAccountSummary;
  canWrite: boolean;
  nowMs: number;
  t: Translate;
}) {
  return (
    <li className="rounded-control border border-black/10 p-4">
      <div className="flex items-start gap-3">
        <span className="admin-avatar" aria-hidden="true">{avatarInitial(account.username)}</span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-base font-semibold text-richBlack">{account.username}</h3>
          {account.displayName === null ? null : (
            <p className="m-0 break-words text-sm text-midGray">{account.displayName}</p>
          )}
          <div className="mt-1 flex flex-wrap gap-2">
            {account.isActive
              ? <StatusBadge label={t('Turned on')} tone="good" />
              : <StatusBadge label={t('Turned off')} tone="neutral" />}
            <PasswordStateBadge account={account} nowMs={nowMs} t={t} />
          </div>
        </div>
      </div>
      <div className="mt-4">
        <AccountFacts account={account} nowMs={nowMs} t={t} />
      </div>
      {canWrite ? <AccountActions account={account} t={t} /> : null}
    </li>
  );
}

function AccountList({ accounts, canWrite, nowMs, t }: {
  accounts: readonly AdminAccountSummary[] | null;
  canWrite: boolean;
  nowMs: number;
  t: Translate;
}) {
  if (accounts === null) {
    return (
      <Callout tone="problem" title={t('The admin accounts could not be loaded.')}>
        {t('Admins set on the server can still sign in. Try again shortly.')}
      </Callout>
    );
  }
  if (accounts.length === 0) {
    return <p className="m-0 text-sm text-richBlack">{t('No admin has been added from this panel yet.')}</p>;
  }
  return (
    <ul className="m-0 grid list-none gap-4 p-0 xl:grid-cols-2">
      {accounts.map((account) => (
        <AccountRow key={account.username} account={account} canWrite={canWrite} nowMs={nowMs} t={t} />
      ))}
    </ul>
  );
}

function AddAdminCard({ settingNames, fineLang, t }: Pick<AdminAccountsSectionProps, 'settingNames' | 'fineLang' | 't'>) {
  const roles: AccountRoleChoice[] = PANEL_ACCOUNT_ROLES.map((role) => ({
    value: role,
    label: t(roleLabel(role)),
    duty: accountRoleDuty(role, t),
  }));
  return (
    <Card
      id="add-admin"
      icon="users"
      title={t('Add an admin')}
      description={t('The panel makes a one-time password. The person chooses their own password the first time they sign in.')}
    >
      <AddAdminAccountForm
        path={ADMIN_ACCOUNT_PATHS.create}
        roles={roles}
        fields={{
          username: t('Username'),
          usernameHint: t('3 to 32 small English letters or numbers, starting with a letter. It cannot be changed later.'),
          displayName: t('Name to show'),
          displayNameHint: t('Optional. The person’s name, so others know who it is.'),
          role: t('Role'),
          submit: t('Add admin'),
        }}
        words={oneTimePasswordWords(t)}
      />
      <div className="mt-4">
        <Disclosure summary={t('Technical details')}>
          <p className="m-0 text-sm" lang={fineLang}>
            The account is a row in admin_accounts (migration 50). The one-time password is made on
            the server, hashed with PBKDF2-SHA256 and a fresh salt, shown once and never stored or
            recorded as text. The first sign-in must choose a new password.
          </p>
          <p className="m-0 mt-2 text-sm" lang={fineLang}>
            super_admin is never made here: it stays in the server settings{' '}
            <code>{settingNames.join(' and ')}</code>, and so do the admins listed there.
          </p>
        </Disclosure>
      </div>
    </Card>
  );
}

export default function AdminAccountsSection(props: AdminAccountsSectionProps) {
  const { environmentAdmins, accounts, canWrite, nowMs, t } = props;
  return (
    <>
      <Card
        id="admin-accounts"
        icon="users"
        title={t('Admin accounts')}
        description={t('Admins added from this panel, and the admins set on the server.')}
      >
        <AccountList accounts={accounts} canWrite={canWrite} nowMs={nowMs} t={t} />

        {environmentAdmins.length === 0 ? null : (
          <>
            <h3 className="mb-0 mt-6 text-sm font-semibold text-richBlack">{t('Set on the server')}</h3>
            <ul className="m-0 mt-3 grid list-none gap-2 p-0">
              {environmentAdmins.map((admin) => (
                <li
                  key={admin.username}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control border border-black/10 bg-offWhite p-3 text-sm"
                >
                  <span className="font-semibold text-richBlack">{admin.username}</span>
                  <span className="text-richBlack">{t(roleLabel(admin.role))}</span>
                  <span className="text-midGray">{t('Set on the server; change it there.')}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {canWrite ? <AddAdminCard settingNames={props.settingNames} fineLang={props.fineLang} t={t} /> : null}
    </>
  );
}
