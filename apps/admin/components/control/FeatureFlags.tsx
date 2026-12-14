// The feature switches on /settings, one row each.
//
// Each flag is genuinely consumed: the Analytics, Maps and Reports-PDF routes
// read it through isFeatureEnabled on the server. The save form is the one the
// page always posted — the same action, `method="post"`, the hidden `key` and
// the hidden NEW `value` sent explicitly ("true" / "false"; a checkbox would
// send nothing when unticked, and an absent field is not the same statement as
// "false") — now behind a two-step confirm that says who is affected.
//
// The button is drawn only for a session holding `settings.write`. That is
// presentation: the action itself calls requireAdminPermission first, so a
// crafted POST is refused regardless of what this page drew.

import type { Translate } from '../../i18n/translate';
import { flagStateWord, flagWords } from '../../lib/adminControlPresentation';
import { ADMIN_FORM_PATHS } from '../../lib/adminFormPaths';
import { formatHumanDate } from '../../lib/adminPresentation';
import type { FeatureFlagView } from '../../lib/adminSettings';
import Card from '../ui/Card';
import ConfirmStep from '../ui/ConfirmStep';
import Disclosure from '../ui/Disclosure';
import Icon, { type IconName } from '../ui/Icon';
import StatusBadge from '../ui/StatusBadge';

interface FeatureFlagsProps {
  flags: readonly FeatureFlagView[];
  canWrite: boolean;
  fineLang: string | undefined;
  t: Translate;
}

function flagIcon(key: string): IconName {
  if (key === 'flag.analytics_enabled') return 'analytics';
  if (key === 'flag.maps_enabled') return 'maps';
  if (key === 'flag.reports_pdf_enabled') return 'reports';
  return 'settings';
}

function lastChange(flag: FeatureFlagView, t: Translate): string {
  if (flag.updatedBy === null) {
    return flag.state === 'enabled' ? t('Never changed, so it is on by default.') : t('No record of who changed it.');
  }
  return flag.updatedAt === null
    ? t('Last changed by {name}.', { name: flag.updatedBy })
    : t('Last changed by {name} on {date}.', { name: flag.updatedBy, date: formatHumanDate(flag.updatedAt, t) });
}

function FlagSwitch({ flag, t }: { flag: FeatureFlagView; t: Translate }) {
  const isOn = flag.state === 'enabled';
  return (
    <ConfirmStep
      label={isOn ? t('Turn off') : t('Turn on')}
      tone={isOn ? 'danger' : 'primary'}
      consequence={
        isOn
          ? t('Every admin loses this part of the panel until someone turns it on again.')
          : t('Every admin whose role allows it can use this part of the panel again.')
      }
      t={t}
    >
      <form method="post" action={ADMIN_FORM_PATHS.setFeatureFlag}>
        <input type="hidden" name="key" value={flag.key} />
        <input type="hidden" name="value" value={isOn ? 'false' : 'true'} />
        <button type="submit" className="admin-button" data-variant={isOn ? 'danger' : 'primary'}>
          {isOn ? t('Yes, turn it off') : t('Yes, turn it on')}
        </button>
      </form>
    </ConfirmStep>
  );
}

export default function FeatureFlags({ flags, canWrite, fineLang, t }: FeatureFlagsProps) {
  return (
    <Card
      id="flags"
      icon="settings"
      title={t('Features')}
      description={t('Turn a part of the panel on or off for every admin.')}
    >
      <ul className="admin-checks">
        {flags.map((flag) => {
          const words = flagWords(flag.key, t);
          const state = flagStateWord(flag.state, t);
          return (
            <li key={flag.key} className="admin-check" data-raised={flag.state === 'unknown' ? 'on' : 'off'}>
              <span className="admin-icon-square" data-tone={flag.state === 'enabled' ? undefined : 'neutral'}>
                <Icon name={flagIcon(flag.key)} />
              </span>
              <div className="admin-check-text">
                <p className="admin-check-title">{words.name}</p>
                <p className="admin-check-plain">{words.sentence}</p>
                <p className="admin-check-plain">{lastChange(flag, t)}</p>
              </div>
              <div className="admin-check-side">
                <StatusBadge label={state.label} tone={state.tone} />
                {canWrite ? <FlagSwitch flag={flag} t={t} /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      {canWrite ? null : (
        <p className="m-0 mt-3 text-sm text-midGray">{t('Your role can look at these, but not change them.')}</p>
      )}
      <div className="mt-4">
        <Disclosure summary={t('Technical details')}>
          <p className="m-0 text-sm" lang={fineLang}>
            Each flag is read by its own page on the server. A disabled flag hides the feature, and
            that page says so. No stored row means enabled; a stored value that is not a boolean
            reads as unknown.
          </p>
          {canWrite ? null : (
            <p className="m-0 mt-2 text-sm" lang={fineLang}>Read-only: this role does not hold settings.write.</p>
          )}
          <ul className="m-0 mt-2 list-none p-0">
            {flags.map((flag) => (
              <li key={flag.key} className="text-sm">
                <span lang={fineLang}>{flag.key}: {flag.state}</span>
              </li>
            ))}
          </ul>
        </Disclosure>
      </div>
    </Card>
  );
}
