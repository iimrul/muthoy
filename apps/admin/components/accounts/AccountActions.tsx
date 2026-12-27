// "What can I do?" on one owner account: give or extend a plan (with the live
// preview), re-check shop and staff limits, and the plain note about the
// phone updating itself. A synchronous server component: the page passes `t`.
//
// THE TWO FORMS ARE THE SAME FORMS. Each is still a plain POST to its
// ADMIN_FORM_PATHS entry with exactly the fields it had (`accountId`; `tier`,
// `days`, `reason`) and the same browser limits; the server re-checks the
// permission and validates with the shared schema whatever arrives. What is
// new is presentation only: a ConfirmStep before the submit button, the
// preview, a starting plan that matches the owner's current paid plan, and
// quick day choices in a <datalist> on the same `days` field.
//
// Rendered only for a role whose EFFECTIVE permissions hold
// subscriptions.write; the others get one plain sentence instead. Hiding is
// not the protection — the action route re-checks.

import ActionButton from '../ActionButton';
import Callout from '../ui/Callout';
import Card from '../ui/Card';
import ConfirmStep from '../ui/ConfirmStep';
import Disclosure from '../ui/Disclosure';
import Icon from '../ui/Icon';
import type { Translate } from '../../i18n/translate';
import { ADMIN_FORM_PATHS } from '../../lib/adminFormPaths';
import {
  GRANT_DAY_PRESETS,
  GRANT_DAYS_MAX,
  GRANT_DAYS_MIN,
  GRANT_DEFAULT_DAYS,
  GRANT_REASON_MAX,
  GRANT_REASON_MIN,
} from '../../lib/adminAccountsPresentation';
import GrantPlanPreview from './GrantPlanPreview';
import ScrollToHash from './ScrollToHash';

/** The id of the plan card's heading: "Give or extend plan" on the owner list opens it. */
const GIVE_PLAN_ID = 'give-plan';

interface AccountActionsProps {
  accountId: string;
  /** The account's tier on record: the plan select starts on it when it is a paid one. */
  currentTier: string;
  mayWrite: boolean;
  nowMs: number;
  basePaidThroughMs: number | null;
  /** `en` in Bengali mode, for the English fine print. */
  fineLang: string | undefined;
  t: Translate;
}

function monthNames(t: Translate): string[] {
  return [
    t('Jan'), t('Feb'), t('Mar'), t('Apr'), t('May'), t('Jun'),
    t('Jul'), t('Aug'), t('Sep'), t('Oct'), t('Nov'), t('Dec'),
  ];
}

function GrantPlanCard({ accountId, currentTier, nowMs, basePaidThroughMs, t }: AccountActionsProps) {
  const startTier = currentTier === 'ultra' ? 'ultra' : 'pro';
  const isPaidNow = currentTier === 'pro' || currentTier === 'ultra';
  // Only when the owner is on a paid plan does a different choice CHANGE it.
  const changeWarnings: Record<string, string> = {
    pro: isPaidNow && currentTier !== 'pro' ? t('This changes the plan from Ultra to Pro.') : '',
    ultra: isPaidNow && currentTier !== 'ultra' ? t('This changes the plan from Pro to Ultra.') : '',
  };

  return (
    <Card
      id={GIVE_PLAN_ID}
      icon="sparkle"
      title={t('Give this owner a paid plan')}
      description={t('Choose the plan and the number of days. If paid days are still left, the new days are added after them.')}
    >
      {/* "Give or extend plan" on the owner list opens /accounts/<id>#give-plan.
          The page streams in behind its loading screen, so after a click the
          browser's own jump found nothing and the page opened at its top
          (2026-12-15); this makes the jump once the card is here. */}
      <ScrollToHash targetId={GIVE_PLAN_ID} />
      {/* Founder decision 2026-11-21 (migration 41). A plain POST like every
          other write here; the shared schema and the RPC both re-check it. */}
      <form method="post" action={ADMIN_FORM_PATHS.grantPlan} className="admin-form max-w-2xl">
        <input type="hidden" name="accountId" value={accountId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="admin-field">
            {t('Plan')}
            <select name="tier" defaultValue={startTier}>
              <option value="pro">{t('Pro')}</option>
              <option value="ultra">{t('Ultra')}</option>
            </select>
          </label>
          <label className="admin-field">
            {t('How many days?')}
            <input
              type="number"
              name="days"
              min={GRANT_DAYS_MIN}
              max={GRANT_DAYS_MAX}
              defaultValue={GRANT_DEFAULT_DAYS}
              list="grant-day-presets"
              inputMode="numeric"
              required
            />
            <span className="admin-field-hint">{t('From 1 to 366 days.')}</span>
          </label>
        </div>
        <datalist id="grant-day-presets">
          {GRANT_DAY_PRESETS.map((days) => (
            <option key={days} value={days} />
          ))}
        </datalist>
        <label className="admin-field">
          {t('Why are you giving this?')}
          <textarea name="reason" required minLength={GRANT_REASON_MIN} maxLength={GRANT_REASON_MAX} rows={2} />
          <span className="admin-field-hint">{t('At least 5 letters. Saved with your name.')}</span>
        </label>
        <GrantPlanPreview
          nowMs={nowMs}
          basePaidThroughMs={basePaidThroughMs}
          initialDays={GRANT_DEFAULT_DAYS}
          initialTier={startTier}
          monthNames={monthNames(t)}
          changeWarnings={changeWarnings}
          words={{
            title: t('Preview'),
            paidUntil: t('New paid-until date'),
            extraUntil: t('Extra time until'),
            alreadyPaid: t('Days already paid'),
            newDays: t('New days'),
            extraTime: t('Extra time (7 days)'),
            today: t('Today'),
            startsToday: t('The new days start today.'),
            startsAfterPaid: t('The new days start after the days already paid.'),
            invalidDays: t('Enter a whole number of days from 1 to 366 to see the dates.'),
            finePrint: t('This is a preview. The server sets the final dates when you confirm.'),
            summary: t('Paid until {paid}, extra time until {extra}.', { paid: '{paid}', extra: '{extra}' }),
          }}
        />
        <ConfirmStep
          label={t('Give plan')}
          consequence={t('The plan and the days above are saved with your name and reason. The shop sees them the next time its phone is online.')}
          t={t}
        >
          <button type="submit" className="admin-button" data-variant="primary">
            <Icon name="check" size={18} />
            {t('Yes, give the plan')}
          </button>
        </ConfirmStep>
      </form>
    </Card>
  );
}

function ReconcileCard({ accountId, t }: AccountActionsProps) {
  return (
    <Card
      icon="refresh"
      title={t('Re-check shop and staff limits')}
      description={t('Makes this owner’s shops and staff match what the plan allows. It does not give or extend a plan.')}
    >
      <ConfirmStep
        label={t('Re-check limits')}
        consequence={t('Extra shops become view-only and extra staff are paused. Those within the limit are switched back on.')}
        t={t}
      >
        <ActionButton
          action={ADMIN_FORM_PATHS.reconcileLimits}
          fieldName="accountId"
          fieldValue={accountId}
          label={t('Yes, re-check now')}
          variant="primary"
          icon="refresh"
        />
      </ConfirmStep>
    </Card>
  );
}

export default function AccountActions(props: AccountActionsProps) {
  const { mayWrite, fineLang, t } = props;

  return (
    <section aria-labelledby="account-actions" className="admin-group">
      <h2 id="account-actions" className="m-0 text-lg font-semibold text-richBlack">
        {t('What can I do?')}
      </h2>
      {mayWrite ? (
        <>
          <GrantPlanCard {...props} />
          <ReconcileCard {...props} />
        </>
      ) : (
        <Callout tone="info" icon="lock">
          {t('Your role can view this page but cannot change plans.')}
        </Callout>
      )}
      {/* E11. The "Refresh entitlement snapshot" button was here. It is gone,
          along with its server action and its POST endpoint — not disabled,
          which would have left the capability live behind a greyed-out
          control. The note below says so plainly; the reason stays in the
          technical details. */}
      <Callout tone="info" title={t('The phone updates its plan by itself')}>
        <p className="m-0">
          {t('The shop’s phone checks its plan whenever it goes online. There is nothing to press for that.')}
        </p>
        <Disclosure summary={t('Technical details')} variant="plain">
          <p className="m-0" lang={fineLang}>
            <strong>Entitlement refresh is not an admin action.</strong>{' '}
            It stamped <code>verified_at</code>, which is the anchor of a device&apos;s offline grace window — so
            pressing it asserted &ldquo;this account was verified just now&rdquo; when no verification had happened,
            and reset the window of a device that should have been made to check in. A device refreshes its own
            snapshot whenever it comes online. This never granted or extended paid access: the RPC does not touch
            tier, status, paid-through or trial dates.
          </p>
        </Disclosure>
      </Callout>
    </section>
  );
}
