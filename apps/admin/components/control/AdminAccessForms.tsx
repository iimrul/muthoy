// The two access forms on /admins, each behind a two-step confirm.
//
// FIELD FOR FIELD what the page posted before: the same ADMIN_FORM_PATHS
// actions, `method="post"`, the same names (`username`, `role`, `isActive`)
// and values (role codes, "true" / "false"). Only the words a person reads
// changed. The server action checks the permission, refuses a change to your
// own account and records the result; nothing here decides anything.
//
// The actor's own name is absent from both lists as well as refused by the
// action: offering it would be offering a button whose only outcome is a
// denial. When nobody else exists the forms are not drawn at all, for the same
// reason, and the card says so.

import type { Translate } from '../../i18n/translate';
import { ADMIN_FORM_PATHS } from '../../lib/adminFormPaths';
import { roleLabel } from '../../lib/adminPresentation';
import { ADMIN_ROLE_NAMES } from '../../lib/adminRoles';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import ConfirmStep from '../ui/ConfirmStep';
import Disclosure from '../ui/Disclosure';

interface AdminAccessFormsProps {
  /** Every username except the signed-in admin's own. */
  others: readonly string[];
  fineLang: string | undefined;
  t: Translate;
}

function UsernameField({ others, t }: { others: readonly string[]; t: Translate }) {
  return (
    <label className="admin-field">
      <span>{t('Person')}</span>
      <select name="username">
        {others.map((username) => (
          <option key={username} value={username}>
            {username}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function AdminAccessForms({ others, fineLang, t }: AdminAccessFormsProps) {
  return (
    <Card
      id="change-access"
      icon="key"
      title={t('Change someone’s access')}
      description={t('Limit a role, pause an account, or sign a person out everywhere.')}
    >
      {others.length === 0 ? (
        <Callout tone="info" title={t('You are the only admin.')}>
          {t('There is nobody else to change. You cannot change your own access.')}
        </Callout>
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          <ConfirmStep
            label={t('Limit or pause')}
            consequence={t('The new limit applies on that person’s next page. A role chosen here can only take away, never add.')}
            t={t}
          >
            <form method="post" action={ADMIN_FORM_PATHS.assignAdminRole} className="admin-form">
              <UsernameField others={others} t={t} />
              <label className="admin-field">
                <span>{t('Role')}</span>
                <select name="role" defaultValue="read_only">
                  {ADMIN_ROLE_NAMES.map((role) => (
                    <option key={role} value={role}>
                      {t(roleLabel(role))}
                    </option>
                  ))}
                </select>
              </label>
              <label className="admin-field">
                <span>{t('Account')}</span>
                <select name="isActive" defaultValue="true">
                  <option value="true">{t('Active: can sign in')}</option>
                  <option value="false">{t('Paused: cannot sign in')}</option>
                </select>
              </label>
              <button type="submit" className="admin-button" data-variant="primary">
                {t('Save')}
              </button>
            </form>
          </ConfirmStep>

          <ConfirmStep
            label={t('Sign out everywhere')}
            tone="danger"
            consequence={t('Every device that person is signed in on is signed out now. They can sign in again with their password.')}
            t={t}
          >
            <form method="post" action={ADMIN_FORM_PATHS.revokeAdminSessions} className="admin-form">
              <UsernameField others={others} t={t} />
              <button type="submit" className="admin-button" data-variant="danger">
                {t('Yes, sign them out')}
              </button>
            </form>
          </ConfirmStep>
        </div>
      )}
      <div className="mt-4">
        <Disclosure summary={t('Technical details')}>
          <p className="m-0 text-sm" lang={fineLang}>
            The result is the INTERSECTION of the environment role and the role chosen here, so
            naming a wider role grants nothing extra. You cannot change your own role.
          </p>
          <p className="m-0 mt-2 text-sm" lang={fineLang}>
            Disabling is this panel’s delete: the table grants no DELETE at all, so the row and its
            history survive.
          </p>
          <p className="m-0 mt-2 text-sm" lang={fineLang}>
            Revoking sessions is forward-only: it cannot revive sessions an earlier revocation
            already killed. You cannot revoke your own.
          </p>
        </Disclosure>
      </div>
    </Card>
  );
}
