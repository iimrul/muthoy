// The address does not lead anywhere: a mistyped link, or a pharmacy or account
// that does not exist (the two drill-downs call notFound() for an id they
// cannot find).
//
// It renders no platform data and performs no query, so it needs no
// permission gate — the same reasoning as the login page. The one thing it
// reads is the display-language cookie, through the translator.

import Link from 'next/link';
import Card from '../components/ui/Card';
import EmptyState from '../components/ui/EmptyState';
import Icon from '../components/ui/Icon';
import PageHero from '../components/ui/PageHero';
import { getTranslator } from '../lib/adminLocale';

export default async function NotFound() {
  const { t } = await getTranslator();

  return (
    <>
      <PageHero
        eyebrow={t('Not found')}
        title={t('This page does not exist')}
        lead={t('The address may be mistyped, or the record may have been removed.')}
      />
      <div className="admin-stack">
        <Card>
          <EmptyState
            illustration="search"
            message={t('Nothing was found at this address.')}
            action={
              <Link href="/" className="admin-button">
                <Icon name="dashboard" size={18} />
                {t('Go to the dashboard')}
              </Link>
            }
          />
        </Card>
      </div>
    </>
  );
}
