// The "System check" on /settings: is the panel set up?
//
// PRESENCE ONLY, as before. Each entry the page receives is a name and a
// boolean (lib/adminSettings.ts `environmentDiagnostics`): there is no field a
// value could be put in, so this card cannot show a secret it was never
// handed. The names themselves are fine print, under "Technical details".

import type { Translate } from '../../i18n/translate';
import { systemCheck, type SystemCheckPurpose, type SystemCheckState } from '../../lib/adminControlPresentation';
import type { EnvironmentDiagnostic } from '../../lib/adminSettings';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import Icon, { type IconName } from '../ui/Icon';
import StatusBadge from '../ui/StatusBadge';
import { TableShell } from '../ui/Table';

interface SystemCheckProps {
  environment: readonly EnvironmentDiagnostic[];
  purposes: ReadonlyMap<string, SystemCheckPurpose>;
  fineLang: string | undefined;
  t: Translate;
}

const STATE_LOOK: Readonly<Record<SystemCheckState, { icon: IconName; tone: 'good' | 'problem' | 'neutral' }>> = {
  ready: { icon: 'check', tone: 'good' },
  missing: { icon: 'alert', tone: 'problem' },
  optional: { icon: 'minus', tone: 'neutral' },
};

function stateWord(state: SystemCheckState, t: Translate): string {
  if (state === 'ready') return t('Ready');
  if (state === 'missing') return t('Missing');
  return t('Not set');
}

export default function SystemCheck({ environment, purposes, fineLang, t }: SystemCheckProps) {
  const checks = environment.map((entry) => ({
    name: entry.name,
    isSet: entry.isSet,
    ...systemCheck(purposes.get(entry.name) ?? 'other', entry.isSet, t),
  }));
  const missing = checks.filter((check) => check.state === 'missing').length;
  return (
    <Card
      id="environment"
      icon="shield"
      title={t('System check')}
      description={t('Is everything the panel needs set up?')}
      action={
        missing === 0 ? (
          <StatusBadge label={t('All clear')} tone="good" />
        ) : (
          <StatusBadge label={t('{count} missing', { count: missing })} tone="problem" />
        )
      }
    >
      <ul className="admin-checks">
        {checks.map((check) => {
          const look = STATE_LOOK[check.state];
          return (
            <li key={check.name} className="admin-check" data-raised={check.state === 'missing' ? 'on' : 'off'}>
              <span className="admin-icon-square" data-tone={look.tone === 'good' ? undefined : look.tone}>
                <Icon name={look.icon} />
              </span>
              <div className="admin-check-text">
                <p className="admin-check-title">{check.title}</p>
                <p className="admin-check-plain">{check.sentence}</p>
              </div>
              <div className="admin-check-side">
                <StatusBadge label={stateWord(check.state, t)} tone={look.tone} />
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-4">
        <Disclosure summary={t('Technical details')}>
          <p className="m-0 mb-3 text-sm" lang={fineLang}>
            Presence only. No value is read into this page, and each secret is reported by the one
            module permitted to name it.
          </p>
          <TableShell label={t('Server settings and whether each one is set')}>
            <thead>
              <tr>
                <th scope="col">{t('Setting')}</th>
                <th scope="col">{t('Status')}</th>
              </tr>
            </thead>
            <tbody>
              {checks.map((check) => (
                <tr key={check.name}>
                  <th scope="row">
                    <span lang={fineLang}>{check.name}</span>
                  </th>
                  <td>{check.isSet ? t('Set') : t('Not set')}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </Disclosure>
      </div>
    </Card>
  );
}
