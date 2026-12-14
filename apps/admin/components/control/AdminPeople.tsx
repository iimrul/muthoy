// The people who can open this panel, one card each, on /admins.
//
// Look only. The directory (who exists, which role, what the assignment row
// narrows) is computed by the page from ADMIN_ROLES and the assignment rows,
// exactly as before; this file only words it. The exact role codes and the
// effective permission list stay one click away under "Technical details".

import type { Translate } from '../../i18n/translate';
import type { AdminRoleAssignment, EffectiveAuthority } from '../../lib/adminAssignments';
import { avatarInitial, personState, personStateWord } from '../../lib/adminControlPresentation';
import { formatHumanDateTime, formatRelativeTime, roleLabel } from '../../lib/adminPresentation';
import { ADMIN_PERMISSIONS, type AdminRole } from '../../lib/adminRoles';
import { formatDhakaDateTime } from '../../lib/adminViews';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import KeyValueList, { type KeyValueItem } from '../ui/KeyValueList';
import StatusBadge from '../ui/StatusBadge';

export interface AdminPerson {
  username: string;
  environmentRole: AdminRole;
  assignment: AdminRoleAssignment | null;
  authority: EffectiveAuthority;
  /** When this person last did something, null when nothing is recorded. */
  lastSeen: string | null;
}

interface AdminPeopleProps {
  people: readonly AdminPerson[];
  actor: string;
  nowMs: number;
  /** False when the activity log could not be read: "last seen" is then not shown at all. */
  hasCompleteHistory: boolean;
  fineLang: string | undefined;
  t: Translate;
}

/**
 * The effective-permissions line of the technical details. A denial keeps ITS
 * REASON rather than an empty list: "disabled" and "no ADMIN_ROLES entry" are
 * different problems with different fixes.
 */
function describeAuthority(authority: EffectiveAuthority): string {
  if (!authority.ok) {
    if (authority.reason === 'assignment_disabled') return 'denied — the account is disabled';
    if (authority.reason === 'sessions_revoked') return 'denied — sessions revoked';
    return 'denied — no ADMIN_ROLES entry';
  }
  if (authority.permissions.length === 0) return 'none — every request is denied';
  return authority.permissions.join(', ');
}

function personFacts(person: AdminPerson, props: AdminPeopleProps): KeyValueItem[] {
  const { nowMs, hasCompleteHistory, t } = props;
  const items: KeyValueItem[] = [
    { id: 'role', label: t('Role'), value: t(roleLabel(person.environmentRole)) },
  ];
  if (person.assignment !== null && person.assignment.role !== person.environmentRole) {
    items.push({ id: 'limit', label: t('Limited here to'), value: t(roleLabel(person.assignment.role)) });
  }
  if (person.authority.ok) {
    items.push({
      id: 'can-use',
      label: t('Can use'),
      value: t('{count} of {total} permissions', {
        count: person.authority.permissions.length,
        total: ADMIN_PERMISSIONS.length,
      }),
    });
  }
  if (hasCompleteHistory) {
    items.push({
      id: 'seen',
      label: t('Last seen'),
      value: person.lastSeen === null ? t('No recent activity') : formatRelativeTime(person.lastSeen, new Date(nowMs), t),
    });
  }
  if (person.assignment?.sessionsRevokedAt) {
    items.push({
      id: 'signed-out',
      label: t('Signed out everywhere'),
      value: formatHumanDateTime(person.assignment.sessionsRevokedAt, t),
    });
  }
  return items;
}

function PersonCard({ person, props }: { person: AdminPerson; props: AdminPeopleProps }) {
  const { actor, fineLang, t } = props;
  const state = personStateWord(personState(person.authority), t);
  const assignment = person.assignment;
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="admin-avatar" aria-hidden="true">{avatarInitial(person.username)}</span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-base font-semibold text-richBlack">{person.username}</h3>
          <div className="mt-1 flex flex-wrap gap-2">
            <StatusBadge label={state.label} tone={state.tone} />
            {person.username === actor ? <StatusBadge label={t('You')} tone="info" icon="user" /> : null}
          </div>
        </div>
      </div>
      <div className="mt-4">
        <KeyValueList columns={1} items={personFacts(person, props)} />
      </div>
      <div className="mt-3">
        <Disclosure summary={t('Technical details')} variant="plain">
          <p className="m-0 text-xs" lang={fineLang}>Environment role: {person.environmentRole}</p>
          <p className="m-0 text-xs" lang={fineLang}>
            Assignment:{' '}
            {assignment === null
              ? 'none — the environment role applies'
              : assignment.role + (assignment.isActive ? '' : ' · DISABLED')}
          </p>
          <p className="m-0 text-xs" lang={fineLang}>Effective permissions: {describeAuthority(person.authority)}</p>
          <p className="m-0 text-xs" lang={fineLang}>
            Sessions revoked:{' '}
            {assignment === null || assignment.sessionsRevokedAt === null
              ? '—'
              : formatDhakaDateTime(assignment.sessionsRevokedAt)}
          </p>
        </Disclosure>
      </div>
    </Card>
  );
}

export default function AdminPeople(props: AdminPeopleProps) {
  const { people, t } = props;
  return (
    <section aria-labelledby="admin-people">
      <h2 id="admin-people" className="sr-only">{t('People')}</h2>
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {people.map((person) => (
          <PersonCard key={person.username} person={person} props={props} />
        ))}
      </div>
    </section>
  );
}
