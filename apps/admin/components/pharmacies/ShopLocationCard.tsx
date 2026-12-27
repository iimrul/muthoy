// "Location": always a calm locked state in the shipped build.
//
// THE LOCATION BLOCK IS GATED TWICE (see app/shops/[id]/page.tsx): the page
// reads the row only with maps.read, and `isPlottable` is false for every shop
// until gate E13 lands a consent record. No coordinate is ever rendered — only
// whether one EXISTS. The fixed reason `LOCATION_CONSENT_BLOCKED_REASON` is
// printed verbatim inside the technical details.

import Link from 'next/link';
import type { Translate } from '../../i18n/translate';
import { LOCATION_CONSENT_BLOCKED_REASON, markerColorForPlan } from '../../lib/adminGeo';
import { formatHumanDate } from '../../lib/adminPresentation';
import Card from '../ui/Card';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import KeyValueList from '../ui/KeyValueList';

interface ShopLocationCardProps {
  mayReadLocation: boolean;
  /** Unreachable while `noLocationConsent` is the consent source. */
  plottable: boolean;
  hasCoordinates: boolean;
  district: string | null;
  capturedAt: string | null;
  plan: string;
  fineLang?: string;
  t: Translate;
}

export default function ShopLocationCard(props: ShopLocationCardProps) {
  const { mayReadLocation, plottable, hasCoordinates, fineLang, t } = props;

  return (
    <Card id="shop-location" title={t('Location')} icon="map-pin">
      {!mayReadLocation ? (
        <EmptyState illustration="locked" message={t('Your account is not allowed to see locations.')}>
          <Disclosure summary={t('Technical details')} variant="plain">
            <p lang={fineLang}>
              Location is not shown, because this account does not hold the maps permission. A
              coordinate is outside the scope of pharmacy read access, so it was not read at all.
            </p>
          </Disclosure>
        </EmptyState>
      ) : plottable ? (
        // Unreachable in the shipped build: the branch exists so that landing a
        // real consent source is a data change rather than new code.
        <KeyValueList
          columns={1}
          items={[
            { id: 'district', label: t('District'), value: props.district ?? '—' },
            { id: 'captured', label: t('Saved on'), value: formatHumanDate(props.capturedAt, t) },
            { id: 'colour', label: t('Map colour for this plan'), value: markerColorForPlan(props.plan) },
          ]}
        />
      ) : (
        <EmptyState
          illustration="locked"
          title={t('Location is switched off for now')}
          message={t('A pharmacy is shown on the map only after its owner agrees, and the app does not ask for that yet.')}
        >
          <p className="text-small text-midGray">
            {hasCoordinates
              ? t('A location is saved, but it stays hidden until the owner agrees.')
              : t('No location is saved for this pharmacy.')}
          </p>
          <Disclosure summary={t('Technical details')} variant="plain">
            <p lang={fineLang}>{LOCATION_CONSENT_BLOCKED_REASON}</p>
            <p lang={fineLang}>
              {hasCoordinates
                ? 'This pharmacy does hold a coordinate pair and a capture timestamp. A capture '
                  + 'timestamp is not consent, so the coordinate is withheld rather than shown.'
                : 'This pharmacy holds no coordinate pair at all, so there is nothing to withhold. '
                  + 'Nothing in the mobile app writes a latitude or a longitude today.'}
            </p>
            <p>
              <Link href="/maps" className="admin-link">
                {t('Open the map')}
              </Link>
            </p>
          </Disclosure>
        </EmptyState>
      )}
    </Card>
  );
}
