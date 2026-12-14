// "Add a new admin" on /admins: the truth, plainly, and no form.
//
// The panel cannot create an account. A new account needs a password hash and
// a role in two server settings (named by lib/adminIdentity.ts, the one module
// allowed to hold those names — this file receives them as a prop and never
// spells one). Creating accounts from the panel needs a database change that is
// waiting for the founder's approval (CLAUDE.md rule 10), so this card explains
// the future steps and offers NO button: a control with nothing behind it is
// worse than none. Nothing here reads, writes, logs or accepts a password.

import type { Translate } from '../../i18n/translate';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import StatusBadge from '../ui/StatusBadge';

interface AddAdminExplainerProps {
  /** The two server setting names, from lib/adminIdentity.ts. */
  settingNames: readonly string[];
  fineLang: string | undefined;
  t: Translate;
}

export default function AddAdminExplainer({ settingNames, fineLang, t }: AddAdminExplainerProps) {
  const steps = [
    t('Choose a name and a role.'),
    t('The panel gives a one-time password.'),
    t('The person signs in and sets their own password.'),
  ];
  return (
    <Card
      id="add-admin"
      icon="users"
      title={t('Add a new admin')}
      description={t('This panel cannot create accounts yet.')}
      action={<StatusBadge label={t('Not available yet')} tone="info" icon="clock" />}
    >
      <p className="m-0 text-sm text-richBlack">
        {t('Adding one from here needs a small database change. It is waiting for the founder’s approval.')}
      </p>
      <p className="m-0 mt-1 text-sm text-richBlack">
        {t('Until then, the developer sets up each new account.')}
      </p>

      <h3 className="mt-5 text-sm font-semibold text-richBlack">{t('How it will work')}</h3>
      <ol className="m-0 mt-3 grid list-none gap-3 p-0 md:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step} className="flex items-start gap-3 rounded-control border border-black/10 bg-offWhite p-3">
            <span className="admin-avatar" aria-hidden="true">{index + 1}</span>
            <span className="text-sm text-richBlack">
              <span className="sr-only">{t('Step {number}:', { number: index + 1 })} </span>
              {step}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-4">
        <Disclosure summary={t('Technical details')}>
          <p className="m-0 text-sm" lang={fineLang}>
            Today a new account needs a PBKDF2 salt and hash, plus a role, in these two server
            environment variables: <code>{settingNames.join(' and ')}</code>. Generate them with{' '}
            <code>scripts/admin-hash-password.mjs</code> and set them in the deployment. Nothing on
            this page reads, writes or accepts a password.
          </p>
        </Disclosure>
      </div>
    </Card>
  );
}
