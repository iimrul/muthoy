import ControlOutcome from '../../components/control/ControlOutcome';
import FeatureFlags from '../../components/control/FeatureFlags';
import SystemCheck from '../../components/control/SystemCheck';
import TemplatePreviews from '../../components/control/TemplatePreviews';
import ErrorNotice from '../../components/ErrorNotice';
import PageHero from '../../components/ui/PageHero';
import { requireAdminPermission } from '../../lib/adminAuthz';
import { systemCheckPurposes } from '../../lib/adminControlPresentation';
import { MAP_TILE_URL_ENV } from '../../lib/adminGeo';
import { ACCOUNTS_ENV_NAMES } from '../../lib/adminIdentity';
import { getTranslator } from '../../lib/adminLocale';
import { outcomeNote } from '../../lib/adminOutcomes';
import { SESSION_ENV_NAMES } from '../../lib/adminSession';
import { settingsView, type AdminSettingsView } from '../../lib/adminSettings';
import { SUPABASE_ENV_NAMES } from '../../lib/env';
import { toDisplayMessage } from '../../lib/errors';

// Batch 3 §8.11 — Settings. 2026-12-14 redesign: feature switches with plain
// names, the messages shown on a phone, and a system check.
//
// THREE SECTIONS, AND ONLY ONE OF THEM IS EDITABLE.
//
//   feature flags   editable, and genuinely consumed — the Analytics, Maps and
//                   Reports-PDF routes read them through isFeatureEnabled;
//   templates       read-only WITH THE REASON, because no admin notification
//                   dispatcher exists anywhere in the product;
//   environment     names and presence only. Never a value.
//
// The write button is rendered only for a session holding `settings.write`.
// That is presentation: the action itself calls requireAdminPermission first,
// so a crafted POST is refused regardless of what this page drew.

export const dynamic = 'force-dynamic';

/** What the form route's success redirect means, in the words the outcome reader expects. */
const SUCCESS_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  setting: 'Saved. The flag now applies on the next request to its page.',
});

/** Which job each reported server setting does, from each owner's own list of names. */
const SYSTEM_CHECK_PURPOSES = systemCheckPurposes({
  database: SUPABASE_ENV_NAMES,
  session: SESSION_ENV_NAMES,
  accounts: ACCOUNTS_ENV_NAMES,
  map: [MAP_TILE_URL_ENV],
});

type SettingsResult = { ok: true; view: AdminSettingsView } | { ok: false; message: string };

async function loadSettings(): Promise<SettingsResult> {
  try {
    return { ok: true, view: await settingsView() };
  } catch (error: unknown) {
    console.error('[admin] settings failed to load:', error);
    return { ok: false, message: toDisplayMessage(error) };
  }
}

interface SettingsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  let canWrite = false;
  try {
    const session = await requireAdminPermission('settings.read');
    canWrite = session.permissions.includes('settings.write');
  } catch (error: unknown) {
    console.error('[admin] settings denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  const { locale, t } = await getTranslator();
  const fine = locale === 'bn' ? 'en' : undefined;
  const hero = (
    <PageHero
      eyebrow={t('Control')}
      title={t('Settings')}
      lead={t('Switch parts of the panel on or off, and check that it is set up.')}
    />
  );

  // The success sentence is keyed by the action name the redirect carried,
  // so a failed or applied-but-unrecorded write never reads as a success.
  const notice = outcomeNote(await searchParams, SUCCESS_MESSAGES);
  const result = await loadSettings();
  if (!result.ok) {
    return (
      <>
        {hero}
        <div className="admin-stack">
          <ErrorNotice message={result.message} t={t} />
        </div>
      </>
    );
  }

  const { flags, templates, environment } = result.view;

  return (
    <>
      {hero}
      <div className="admin-stack">
        <ControlOutcome
          note={notice}
          successTitles={{
            [SUCCESS_MESSAGES.setting ?? '']: t('Saved. The change applies the next time someone opens that page.'),
          }}
          fineLang={fine}
          t={t}
        />
        <FeatureFlags flags={flags} canWrite={canWrite} fineLang={fine} t={t} />
        <TemplatePreviews templates={templates} fineLang={fine} t={t} />
        <SystemCheck environment={environment} purposes={SYSTEM_CHECK_PURPOSES} fineLang={fine} t={t} />
        <p className="m-0 text-sm text-midGray">{t('Nothing on this page can change the servers themselves.')}</p>
      </div>
    </>
  );
}
