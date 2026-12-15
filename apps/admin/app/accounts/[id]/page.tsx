import Link from 'next/link';
import { notFound } from 'next/navigation';
import AccountActions from '../../../components/accounts/AccountActions';
import AccountOverview from '../../../components/accounts/AccountOverview';
import AccountRecords from '../../../components/accounts/AccountRecords';
import { ownerTitle } from '../../../components/accounts/OwnerPharmacyList';
import ErrorNotice from '../../../components/ErrorNotice';
import Icon from '../../../components/ui/Icon';
import OutcomeBanner from '../../../components/ui/OutcomeBanner';
import PageHero from '../../../components/ui/PageHero';
import type { Translate } from '../../../i18n/translate';
import { grantBasePaidThrough } from '../../../lib/adminAccountsPresentation';
import { requireAdminPermission } from '../../../lib/adminAuthz';
import { getTranslator } from '../../../lib/adminLocale';
import { OUTCOME_SENTENCES, outcomeNote } from '../../../lib/adminOutcomes';
import { getAccountDetail, type AccountDetailView } from '../../../lib/adminQueries';
import { EMPTY_VALUE, isUuid } from '../../../lib/adminViews';
import { toDisplayMessage } from '../../../lib/errors';

export const dynamic = 'force-dynamic';

interface AccountPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// E11: the `refresh` entry was HERE and is deliberately gone with the action
// it described. A success message for a withdrawn capability is a claim that
// something happened.
//
// The three-outcome reading itself moved to lib/adminOutcomes.ts (§8.9d): this
// page and /payments each had their own copy, and a third outcome spread across
// two private copies is how one page ends up telling the truth and the other
// one not. The keys stay `reconcile` and `grant`: the form route redirects with
// those words (lib/adminFormRoute.ts).
const OUTCOME_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  reconcile: 'Plan limits reconciled.',
  grant: 'Plan granted. The shop picks it up the next time its phone is online.',
});

/**
 * The outcome of a form post, said plainly. Rendered ONLY when the URL carries
 * one. The two fixed sentences of lib/adminOutcomes.ts stay word for word
 * (marked English); the plain line beside them never says "nothing changed".
 */
function OutcomeNotice({ note, fineLang, t }: { note: string | null; fineLang: string | undefined; t: Translate }) {
  if (note === null) return null;
  if (note === OUTCOME_SENTENCES.applied_unrecorded) {
    return (
      <OutcomeBanner tone="problem" title={t('It worked, but the record of it could not be saved.')}>
        <p className="m-0">{t('Do not press it again. Tell the technical person.')}</p>
        <p className="m-0" lang={fineLang}>{note}</p>
      </OutcomeBanner>
    );
  }
  if (note === OUTCOME_SENTENCES.failed) {
    return (
      <OutcomeBanner tone="attention" title={t('We are not sure it worked.')}>
        <p className="m-0">{t('Look at the plan below before you try again.')}</p>
        <p className="m-0" lang={fineLang}>{note}</p>
      </OutcomeBanner>
    );
  }
  return note === OUTCOME_MESSAGES.grant ? (
    <OutcomeBanner tone="success" title={t('Done. The plan was given.')}>
      {t('The dates below are the new ones. The shop sees them the next time its phone is online.')}
    </OutcomeBanner>
  ) : (
    <OutcomeBanner tone="success" title={t('Done. Limits re-checked.')} />
  );
}

/** One read and the page's ONE clock, taken together (React's purity rule keeps Date.now() out of a render). */
async function loadAccount(id: string): Promise<{ detail: AccountDetailView | null; nowMs: number }> {
  const detail = await getAccountDetail(id);
  return { detail, nowMs: Date.now() };
}

export default async function AccountDetailPage({ params, searchParams }: AccountPageProps) {
  let session;
  try {
    session = await requireAdminPermission('accounts.read');
  } catch (error: unknown) {
    console.error('[admin] account detail denied:', error);
    const { t } = await getTranslator();
    return <ErrorNotice message={toDisplayMessage(error)} t={t} />;
  }

  // The route param is client input and it decides WHICH account a
  // service-role read returns, so it is validated before it reaches a query.
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const { locale, t } = await getTranslator();
  const fine = locale === 'bn' ? 'en' : undefined;
  const back = { href: '/accounts', label: t('Owner accounts') };

  let loaded: { detail: AccountDetailView | null; nowMs: number };
  try {
    loaded = await loadAccount(id);
  } catch (error: unknown) {
    console.error('[admin] account detail failed to load:', error);
    return (
      <>
        <PageHero eyebrow={t('Business')} title={t('Owner account')} back={back} />
        <div className="admin-stack">
          <ErrorNotice message={toDisplayMessage(error)} t={t} />
        </div>
      </>
    );
  }
  const { detail, nowMs } = loaded;
  if (detail === null) notFound();

  const { account, entitlement } = detail;
  const note = outcomeNote(await searchParams, OUTCOME_MESSAGES);
  // Batch 3 §4.3: the EFFECTIVE set, so an assignment row that narrowed this
  // account hides the control it has already taken away.
  const mayWrite = session.permissions.includes('subscriptions.write');
  // The main pharmacy is in the rows read (its name may still be blank).
  const hasMainPharmacy = account.primaryShopName !== EMPTY_VALUE;
  // The page is about the OWNER: named by the main pharmacy, with every one of
  // their pharmacies listed below ("This owner's pharmacies").
  const hasSeveral = account.pharmacies.length > 1;

  return (
    <>
      <PageHero
        eyebrow={t('Owner account')}
        title={ownerTitle(account.primaryShopName, t)}
        lead={t('What this owner can use, until when, and what you can do.')}
        back={back}
        actions={
          hasMainPharmacy ? (
            <Link href={`/shops/${account.primaryShopId}`} className="admin-button">
              <Icon name="store" size={18} />
              {hasSeveral ? t('Open the main pharmacy') : t('Open the pharmacy')}
            </Link>
          ) : null
        }
      />
      <div className="admin-stack">
        <OutcomeNotice note={note} fineLang={fine} t={t} />
        <AccountOverview
          account={account}
          entitlement={entitlement}
          subscriptions={detail.subscriptions}
          nowMs={nowMs}
          fineLang={fine}
          t={t}
        />
        <AccountActions
          accountId={account.id}
          currentTier={account.tier}
          mayWrite={mayWrite}
          nowMs={nowMs}
          basePaidThroughMs={grantBasePaidThrough(detail.subscriptions)}
          fineLang={fine}
          t={t}
        />
        <AccountRecords
          accountId={account.id}
          primaryShopId={account.primaryShopId}
          shops={detail.shops}
          subscriptions={detail.subscriptions}
          memberships={detail.memberships}
          fineLang={fine}
          t={t}
        />
      </div>
    </>
  );
}
