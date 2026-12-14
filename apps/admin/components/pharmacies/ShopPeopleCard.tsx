// "People with access": who can use this pharmacy, by role, and since when.
// The membership and user ids are not shown here (they go to the page's
// Technical details); names are not read by this page at all.

import { formatNumber } from '@muthoy/utils';
import type { Translate } from '../../i18n/translate';
import { memberRoleKind, peopleBreakdown } from '../../lib/adminPharmacyPresentation';
import { formatHumanDate, humanizeKey } from '../../lib/adminPresentation';
import type { MembershipRow } from '../../lib/adminViews';
import SegmentedBar from '../charts/SegmentedBar';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';
import StatusBadge from '../ui/StatusBadge';
import { TableShell } from '../ui/Table';

interface ShopPeopleCardProps {
  memberships: readonly MembershipRow[];
  fineLang?: string;
  t: Translate;
}

function roleWord(role: string, t: Translate, fineLang?: string) {
  const kind = memberRoleKind(role);
  if (kind === 'owner') return t('Owner');
  if (kind === 'manager') return t('Manager');
  if (kind === 'staff') return t('Staff');
  return <span lang={fineLang}>{humanizeKey(role)}</span>;
}

export default function ShopPeopleCard({ memberships, fineLang, t }: ShopPeopleCardProps) {
  const people = peopleBreakdown(memberships);
  const parts = [
    { label: t('Owner'), value: people.owners, series: 1 },
    { label: t('Manager'), value: people.managers, series: 2 },
    { label: t('Staff'), value: people.staff, series: 3 },
    { label: t('Other role'), value: people.others, series: 4 },
    { label: t('Paused'), value: people.paused },
  ].filter((part) => part.value > 0);

  return (
    <Card
      title={t('People with access')}
      description={
        people.total === 0
          ? t('Nobody is linked to this pharmacy yet.')
          : t('{count} people are linked to this pharmacy.', { count: formatNumber(people.total) })
      }
      icon="users"
    >
      {people.total === 0 ? (
        <EmptyState illustration="none" message={t('Nobody is linked to this pharmacy yet.')} />
      ) : (
        <>
          <SegmentedBar label={t('People with access, by role')} parts={parts} showShare={false} />
          <TableShell label={t('People with access')}>
            <thead>
              <tr>
                <th scope="col">{t('Role')}</th>
                <th scope="col">{t('Status')}</th>
                <th scope="col">{t('Added on')}</th>
              </tr>
            </thead>
            <tbody>
              {memberships.map((member) => (
                <tr key={member.id}>
                  <th scope="row">{roleWord(member.role, t, fineLang)}</th>
                  <td>
                    {member.isActive ? (
                      <StatusBadge label={t('Active')} tone="good" />
                    ) : (
                      <StatusBadge label={t('Paused')} tone="neutral" />
                    )}
                  </td>
                  <td className="admin-nowrap">{formatHumanDate(member.createdAt, t)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </>
      )}
    </Card>
  );
}
