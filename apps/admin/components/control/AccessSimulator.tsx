// The ACCESS SIMULATOR on /admins: pick one of the four roles and see which
// pages of the menu it can open and what else it can do.
//
// BUILT FROM THE ENFORCED MATRIX. `roleAccess` (lib/adminControlPresentation.ts)
// reads `permissionMatrix()` — the same table lib/adminAuthz.ts decides with —
// so this preview cannot promise a role something the server refuses. Nothing
// about a role's abilities is written here.
//
// NO JAVASCRIPT. The four choices are real radio inputs (arrow keys move
// between them, as in any radio group); each answer panel is hidden until the
// wrapper `:has()` its radio checked (Tailwind `group-has-[…]`). Every class is
// written whole below, because Tailwind keeps only class names it can read.
// Without CSS all four panels are simply shown one after another.

import type { Translate } from '../../i18n/translate';
import { roleAccess, permissionWord, type RoleAccess } from '../../lib/adminControlPresentation';
import { roleLabel } from '../../lib/adminPresentation';
import { ADMIN_ROLE_NAMES, permissionMatrix, type AdminRole } from '../../lib/adminRoles';
import Meter from '../charts/Meter';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import Icon from '../ui/Icon';
import { TableShell } from '../ui/Table';

const ROLE_CONTROLS: Readonly<Record<AdminRole, { id: string; show: string }>> = {
  super_admin: { id: 'access-role-super', show: 'group-has-[#access-role-super:checked]:block' },
  billing: { id: 'access-role-billing', show: 'group-has-[#access-role-billing:checked]:block' },
  support: { id: 'access-role-support', show: 'group-has-[#access-role-support:checked]:block' },
  read_only: { id: 'access-role-readonly', show: 'group-has-[#access-role-readonly:checked]:block' },
};

/** The role shown first. Any of the four would do; the first in the list is the least surprising. */
const FIRST_ROLE: AdminRole = ADMIN_ROLE_NAMES[0];

function AccessItem({ label, allowed, t }: { label: string; allowed: boolean; t: Translate }) {
  return (
    <li className="flex items-start gap-2 py-1 text-sm">
      <Icon name={allowed ? 'check' : 'lock'} size={18} className={allowed ? 'mt-0.5 text-success' : 'mt-0.5 text-midGray'} />
      <span className="min-w-0">
        <span className={allowed ? 'text-richBlack' : 'text-midGray'}>{label}</span>
        <span className="block text-xs text-midGray">{allowed ? t('Allowed') : t('Not allowed')}</span>
      </span>
    </li>
  );
}

function RolePanel({ access, t }: { access: RoleAccess; t: Translate }) {
  const control = ROLE_CONTROLS[access.role];
  const role = t(roleLabel(access.role));
  const pages = access.groups.reduce((sum, group) => sum + group.destinations.length, 0);
  const headingId = control.id + '-answer';
  return (
    <div className={'hidden ' + control.show} role="group" aria-labelledby={headingId}>
      <h3 id={headingId} className="text-base font-semibold text-richBlack">
        {t('What {role} can do', { role })}
      </h3>
      <div className="mt-3 max-w-md">
        <p className="m-0 text-sm text-richBlack">
          {t('Opens {open} of {total} pages in the menu.', { open: access.openCount, total: pages })}
        </p>
        <div className="mt-2">
          <Meter value={access.openCount} max={pages} label={t('Opens {open} of {total} pages in the menu.', { open: access.openCount, total: pages })} tone={access.openCount === pages ? 'good' : 'info'} />
        </div>
      </div>

      <div className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-5">
        {access.groups.map((group) => (
          <div key={group.id} className="min-w-0">
            <p className="admin-eyebrow m-0">{group.title === null ? t('Home') : t(group.title)}</p>
            <ul className="m-0 mt-1 list-none p-0">
              {group.destinations.map((item) => (
                <AccessItem key={item.href} label={t(item.label)} allowed={item.canOpen} t={t} />
              ))}
            </ul>
          </div>
        ))}
      </div>

      <h4 className="mt-6 text-sm font-semibold text-richBlack">{t('Other things it can do')}</h4>
      <p className="m-0 mt-1 text-sm text-midGray">
        {t('{count} of {total} allowed.', { count: access.abilityCount, total: access.abilities.length })}
      </p>
      <ul className="m-0 mt-2 grid list-none gap-x-6 p-0 sm:grid-cols-2">
        {access.abilities.map((ability) => (
          <AccessItem key={ability.permission} label={permissionWord(ability.permission, t)} allowed={ability.can} t={t} />
        ))}
      </ul>
    </div>
  );
}

/** The permission codes per role, for the technical reader. Same matrix. */
function MatrixTable({ fineLang, t }: { fineLang: string | undefined; t: Translate }) {
  return (
    <TableShell label={t('Permissions of each role')}>
      <thead>
        <tr>
          <th scope="col">{t('Permission')}</th>
          {ADMIN_ROLE_NAMES.map((role) => (
            <th key={role} scope="col">{t(roleLabel(role))}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {permissionMatrix().map((row) => (
          <tr key={row.permission}>
            <th scope="row">
              <span className="admin-cell-primary">{permissionWord(row.permission, t)}</span>
              <span className="admin-cell-sub" lang={fineLang}>{row.permission}</span>
            </th>
            {/* The row's own cells, in the order the matrix produced them. */}
            {row.roles.map((cell) => (
              <td key={cell.role}>
                {cell.granted ? (
                  <>
                    <Icon name="check" size={16} className="text-success" />
                    <span className="sr-only">{t('Yes')}</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true" className="text-midGray">—</span>
                    <span className="sr-only">{t('No')}</span>
                  </>
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}

export default function AccessSimulator({ fineLang, t }: { fineLang: string | undefined; t: Translate }) {
  return (
    <Card
      id="access-simulator"
      icon="shield"
      title={t('Try a role')}
      description={t('Pick a role to see what a person with it can open and do.')}
    >
      <div className="group">
        <fieldset className="m-0 border-0 p-0">
          <legend className="sr-only">{t('Choose a role')}</legend>
          <div className="flex flex-wrap gap-2">
            {ADMIN_ROLE_NAMES.map((role) => (
              <label
                key={role}
                htmlFor={ROLE_CONTROLS[role].id}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-black/10 bg-white px-4 text-sm font-semibold text-richBlack transition-colors has-[:checked]:border-brand-green has-[:checked]:bg-brand-softGreen has-[:checked]:text-brand-deepGreen has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-green"
              >
                <input
                  type="radio"
                  name="access-simulator-role"
                  id={ROLE_CONTROLS[role].id}
                  value={role}
                  defaultChecked={role === FIRST_ROLE}
                  className="sr-only"
                />
                {t(roleLabel(role))}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-5 border-t border-black/10 pt-5">
          {ADMIN_ROLE_NAMES.map((role) => (
            <RolePanel key={role} access={roleAccess(role)} t={t} />
          ))}
        </div>
      </div>
      <p className="m-0 mt-4 text-xs text-midGray">
        {t('This is a preview. It changes nothing.')}
      </p>
      <div className="mt-3">
        <Disclosure summary={t('Technical details')}>
          <p className="m-0 mb-3 text-sm" lang={fineLang}>
            Rendered from ROLE_PERMISSIONS itself, so it cannot drift from the code that decides.
          </p>
          <MatrixTable fineLang={fineLang} t={t} />
        </Disclosure>
      </div>
    </Card>
  );
}
