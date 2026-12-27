import AccessSimulator from '../../components/control/AccessSimulator';
import AdminAccessForms from '../../components/control/AdminAccessForms';
import AdminAccountsSection from '../../components/control/AdminAccountsSection';
import AdminPeople, { type AdminPerson } from '../../components/control/AdminPeople';
import ControlOutcome from '../../components/control/ControlOutcome';
import SecurityHistory from '../../components/control/SecurityHistory';
import ErrorNotice from '../../components/ErrorNotice';
import Callout from '../../components/ui/Callout';
import EmptyState from '../../components/ui/EmptyState';
import PageHero from '../../components/ui/PageHero';
import { listAdminAccounts, type AdminAccountSummary } from '../../lib/adminAccountStore';
import { auditHistory } from '../../lib/adminAuditStore';
import { filterAuditEntriesByActionFamilies } from '../../lib/adminAuditViews';
import { resolveEffectiveAuthority, type AdminRoleAssignment } from '../../lib/adminAssignments';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { lastSeenAt } from '../../lib/adminControlPresentation';
import { ACCOUNTS_ENV_NAMES } from '../../lib/adminIdentity';
import { listRoleAssignments } from '../../lib/adminIdentityStore';
import { getTranslator } from '../../lib/adminLocale';
import { outcomeNote } from '../../lib/adminOutcomes';
import { parseAdminRoles } from '../../lib/adminRoles';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.8 — Admin Users & Roles. 2026-12-14 redesign: people as cards,
// the two access forms behind a two-step confirm, an access simulator and the
// security history as a timeline. (Its "Add a new admin" explainer became the
// working "Add an admin" card on 2026-12-15, below.)
//
// THE MATRIX IS RENDERED FROM `ROLE_PERMISSIONS` ITSELF (through
// `permissionMatrix()`), both in the simulator and in its technical table, so
// it cannot drift from the thing that decides. A hand-written table of the same
// information would be a second source of truth.
//
// THE EFFECTIVE SET IS THE INTERSECTION, and it is shown. §4.3: an assignment
// row can narrow a role or deny it outright; it can never widen one. Each card
// shows the environment role, any narrowing, and how many permissions are left;
// the exact codes are under "Technical details".
//
// ADMIN ACCOUNTS (migration 50, founder 2026-12-15). A super_admin adds an
// admin here: billing, support or read only, never super_admin, which stays
// in the server settings with every admin listed there. The panel makes a
// one-time password, shows it once (components/control/
// AdminAccountPasswordTools.tsx asks a JSON route for it) and the person must
// choose their own at first sign-in. The list reads the accounts' summaries
// only, never a salt or a hash. Nothing on this page reads, logs or stores a
// password; the one-time password exists in the browser's memory until "Done".

export const dynamic = 'force-dynamic';

/**
 * §8.8's three families: role management, logins and session events.
 *
 * GATE 5 FINDING 15: this history was specified and absent. Matched by PREFIX
 * against the recorded action name, so a new `admins.*` or `session.*` action
 * appears the day it is added rather than the day somebody remembers to list
 * it here. `login` is dotless and is matched whole.
 */
const SECURITY_ACTION_PREFIXES = ['admins.', 'login', 'session.'] as const;

/** What the form route's success redirect means, in the words the outcome reader expects. */
const SUCCESS_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  assign_role: 'Saved. The new limit applies on that account’s next request.',
  revoke_sessions: 'Saved. Every session that account held is refused from now on.',
  // Migration 50: the three row actions on a panel-made account.
  account_role: 'Saved. The new role applies on that account’s next request.',
  account_active: 'Saved. The account’s on or off state applies on its next request.',
  account_sessions: 'Saved. Every session that account held is refused from now on.',
});

type AdminsResult =
  | { ok: true; assignments: readonly AdminRoleAssignment[]; nowMs: number }
  | { ok: false; message: string };

/**
 * The rows, and the instant they were read at.
 *
 * The clock is read HERE rather than in the render body. React's purity rule is
 * right to refuse `Date.now()` during render, and reading it beside the query
 * is also more honest: the authority shown describes the moment the rows were
 * fetched. It is the page's ONE clock: "last seen" is measured from it too.
 */
async function loadAssignments(): Promise<AdminsResult> {
  try {
    return { ok: true, assignments: await listRoleAssignments(), nowMs: Date.now() };
  } catch (error: unknown) {
    console.error('[admin] the admin directory failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

/**
 * The panel-made accounts, or null when they cannot be read. Their own
 * failure: the server's admins and their forms still render, because those do
 * not depend on this table (until migration 50 is applied it does not exist).
 */
async function loadAccounts(): Promise<AdminAccountSummary[] | null> {
  try {
    return await listAdminAccounts();
  } catch (error: unknown) {
    console.error('[admin] the admin accounts failed to load:', error);
    return null;
  }
}

interface AdminsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminsPage({ searchParams }: AdminsPageProps) {
  let actor = '';
  let canWrite = false;
  try {
    const session = await requireAdminPermission('admins.read');
    actor = session.username;
    canWrite = session.permissions.includes('admins.write');
  } catch (error: unknown) {
    console.error('[admin] admin directory denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  const fine = locale === 'bn' ? 'en' : undefined;
  const hero = (lead?: string) => (
    <PageHero eyebrow={t('Control')} title={t('Admins')} lead={lead} />
  );

  const notice = outcomeNote(await searchParams, SUCCESS_MESSAGES);

  const [result, accounts] = await Promise.all([loadAssignments(), loadAccounts()]);
  if (!result.ok) {
    return (
      <>
        {hero()}
        <div className="admin-stack">
          <ErrorNotice message={result.message} t={t} />
        </div>
      </>
    );
  }

  // The environment allowlist is the set of accounts that EXIST. An assignment
  // row for a name the environment does not know is dead weight that becomes
  // authority the day somebody adds that name, so the directory is keyed on the
  // environment and the rows are joined onto it.
  const environmentRoles = parseAdminRoles(process.env.ADMIN_ROLES);
  const byUsername = new Map(result.assignments.map((row) => [row.username, row]));

  // §8.8's security history. The filter lives in lib/adminAuditViews.ts, so
  // this page and the Audit page cannot disagree about what an entry is.
  // GATE 5 DELTA FINDING 7: one pass, so nothing can be duplicated or merged.
  // ROUND 11 FINDING 5: the DURABLE log, filtered server-side by the same
  // prefixes, so a long history is not truncated before the filter runs.
  const history = await auditHistory({ actionPrefixes: SECURITY_ACTION_PREFIXES });
  const securityHistory = filterAuditEntriesByActionFamilies(history.entries, SECURITY_ACTION_PREFIXES);

  // `sessionIssuedAtMs` is the instant the rows were read, deliberately: the
  // question answered is what a session minted now would be allowed to do. A
  // revoked account can still sign in again, which is why revocation is its
  // own line rather than being folded into the state.
  const nowMs = result.nowMs;

  const people: AdminPerson[] = [...environmentRoles.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([username, environmentRole]) => {
      const assignment = byUsername.get(username) ?? null;
      return {
        username,
        environmentRole,
        assignment,
        authority: resolveEffectiveAuthority({ environmentRole, assignment, sessionIssuedAtMs: nowMs }),
        lastSeen: lastSeenAt(securityHistory, username),
      };
    });
  const others = people.map((person) => person.username).filter((username) => username !== actor);
  // "You are the only admin" would be false beside panel-made accounts, which
  // carry their own controls in the accounts card.
  const showAccessForms = others.length > 0 || accounts === null || accounts.length === 0;

  return (
    <>
      {hero(t('People who can open this panel, and what each one can do.'))}
      <div className="admin-stack">
        <ControlOutcome
          note={notice}
          successTitles={{
            [SUCCESS_MESSAGES.assign_role ?? '']: t('Saved. The new access applies on that person’s next page.'),
            [SUCCESS_MESSAGES.revoke_sessions ?? '']: t('Done. That person is signed out everywhere.'),
            [SUCCESS_MESSAGES.account_role ?? '']: t('Saved. The new role applies on that person’s next page.'),
            [SUCCESS_MESSAGES.account_active ?? '']: t('Saved. The change applies on that person’s next page.'),
          }}
          fineLang={fine}
          t={t}
        />

        {people.length === 0 ? (
          <EmptyState
            illustration="none"
            message={t('No admin account is set up, so nobody can use this panel.')}
          >
            <p className="m-0 text-sm" lang={fine}>
              ADMIN_ROLES names no account, so this panel has no admin users. Accounts are
              provisioned in the server environment, not here.
            </p>
          </EmptyState>
        ) : (
          <AdminPeople
            people={people}
            actor={actor}
            nowMs={nowMs}
            hasCompleteHistory={history.unavailable === null}
            fineLang={fine}
            t={t}
          />
        )}

        <AdminAccountsSection
          environmentAdmins={people.map((person) => ({ username: person.username, role: person.environmentRole }))}
          accounts={accounts}
          canWrite={canWrite}
          nowMs={nowMs}
          settingNames={ACCOUNTS_ENV_NAMES}
          fineLang={fine}
          t={t}
        />

        {canWrite ? (
          showAccessForms ? <AdminAccessForms others={others} fineLang={fine} t={t} /> : null
        ) : (
          <Callout tone="info" title={t('You can look, but not change access.')}>
            <span lang={fine}>Read-only: this role does not hold admins.write.</span>
          </Callout>
        )}

        <AccessSimulator fineLang={fine} t={t} />

        <SecurityHistory
          entries={securityHistory}
          unavailable={history.unavailable}
          nowMs={nowMs}
          fineLang={fine}
          t={t}
        />
      </div>
    </>
  );
}
