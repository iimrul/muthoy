import { ENGLISH, type Translate } from '../i18n/translate';
import { formatPhone, formatRegistrationDate, type PharmacyRow } from '../lib/platformStats';
import UiEmptyState from './ui/EmptyState';
import PlanBadge from './ui/PlanBadge';
import StatusBadge from './ui/StatusBadge';
import { PrimaryCell, TableShell } from './ui/Table';

// Imports the pure module, never lib/queries.ts — a presentational component
// must not be able to pull a server-only module into its import graph.
//
// 2026-12-08 redesign: the kit's table (sticky header, hover row), the
// pharmacy's name as the strong first cell, and the plan and the status as
// badges — an icon and a word, never a raw key.

interface PharmacyTableProps {
  pharmacies: readonly PharmacyRow[];
  t?: Translate;
}

const COLUMN_HEADINGS = ['Shop name', 'Phone', 'Registered', 'Plan', 'Commercial status'] as const;

const EMPTY_VALUE = '—';

export default function PharmacyTable({ pharmacies, t = ENGLISH }: PharmacyTableProps) {
  if (pharmacies.length === 0) {
    return <UiEmptyState message={t('No pharmacies have registered yet.')} />;
  }

  return (
    <TableShell label={t('Pharmacies')}>
      <thead>
        <tr>
          {COLUMN_HEADINGS.map((heading) => (
            <th key={heading} scope="col">
              {t(heading)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {pharmacies.map((pharmacy) => (
          <tr key={pharmacy.id}>
            <td>
              <PrimaryCell title={pharmacy.name} href={`/shops/${pharmacy.id}`} />
            </td>
            <td className="admin-nowrap">{formatPhone(pharmacy.phone)}</td>
            <td className="admin-nowrap">{formatRegistrationDate(pharmacy.registeredAt)}</td>
            <td>
              {/* `shops.plan` is free text: an empty one is a dash, never a
                  plan name this panel made up. */}
              {pharmacy.plan.trim() === '' ? EMPTY_VALUE : <PlanBadge tier={pharmacy.plan.trim()} t={t} />}
            </td>
            <td>
              <StatusBadge status={pharmacy.commercialStatus} t={t} />
            </td>
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}
