// The one filter row above the pharmacy list. Still a GET form: every view
// has a URL, `page` is not carried (a new filter starts on page one), and the
// option VALUES stay the raw keys the shared schema validates — only the words
// a person reads changed.
//
// The "joined between" dates sit behind a small disclosure so the row stays
// calm; it opens by itself when a date is already set.

import type { Translate } from '../../i18n/translate';
import { COMMERCIAL_STATUSES } from '../../lib/adminViews';
import Disclosure from '../ui/Disclosure';
import { clearHrefKeeping, FilterActions, FilterBar, FilterField } from '../ui/FilterBar';

export interface PharmacyFilterValues {
  search: string;
  district: string;
  plan: string;
  status: string;
  sort: string;
  from: string;
  to: string;
}

interface PharmacyFiltersProps {
  values: PharmacyFilterValues;
  /** Districts present in the data. Empty when they could not be read (a bad link). */
  districts: readonly string[];
  /** Kept as hidden fields, so a filter change does not drop them. */
  hidden?: Readonly<Record<string, string>>;
  t: Translate;
}

/** The words for a commercial status, by its stored key. */
function accessOption(status: string, t: Translate): string {
  if (status === 'active') return t('Working normally');
  if (status === 'read_only') return t('Limited: view only');
  return status;
}

export default function PharmacyFilters({ values, districts, hidden = {}, t }: PharmacyFiltersProps) {
  const planOptions = [
    { value: '', label: t('All plans') },
    { value: 'free', label: t('Free') },
    { value: 'pro', label: t('Pro') },
    { value: 'ultra', label: t('Ultra') },
  ];
  // Round 13 finding 8: built from the schema's own allowed values.
  const statusOptions = [
    { value: '', label: t('Any access') },
    ...COMMERCIAL_STATUSES.map((status) => ({ value: status, label: accessOption(status, t) })),
  ];
  const sortOptions = [
    { value: 'registered_desc', label: t('Newest first') },
    { value: 'registered_asc', label: t('Oldest first') },
    { value: 'activity_desc', label: t('Recently updated first') },
    { value: 'activity_asc', label: t('Longest without an update first') },
  ];
  // A typed district the list does not hold (an old link) is still shown,
  // so the form says what the page is actually filtering on.
  const districtValues =
    values.district !== '' && !districts.includes(values.district) ? [values.district, ...districts] : districts;
  const hasDates = values.from !== '' || values.to !== '';

  return (
    <FilterBar label={t('Find a pharmacy')} hidden={hidden}>
      <FilterField label={t('Name or phone')} wide>
        <input
          type="search"
          name="search"
          defaultValue={values.search}
          placeholder={t('Banani, or 01712…')}
          maxLength={120}
        />
      </FilterField>
      <FilterField label={t('District')}>
        <select name="district" defaultValue={values.district}>
          <option value="">{t('All districts')}</option>
          {districtValues.map((district) => (
            <option key={district} value={district}>
              {district}
            </option>
          ))}
        </select>
      </FilterField>
      <FilterField label={t('Plan')}>
        <select name="plan" defaultValue={values.plan}>
          {planOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </FilterField>
      <FilterField label={t('Shop access')}>
        <select name="status" defaultValue={values.status}>
          {statusOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </FilterField>
      <FilterField label={t('Order')}>
        <select name="sort" defaultValue={values.sort}>
          {sortOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </FilterField>
      <div className="col-span-2 w-full">
        <Disclosure summary={t('Joined between two dates')} variant="plain" open={hasDates}>
          <div className="flex flex-wrap gap-4">
            <FilterField label={t('From')}>
              <input type="date" name="from" defaultValue={values.from} />
            </FilterField>
            <FilterField label={t('To')}>
              <input type="date" name="to" defaultValue={values.to} />
            </FilterField>
          </div>
        </Disclosure>
      </div>
      <FilterActions t={t} clearHref={clearHrefKeeping(hidden)} />
    </FilterBar>
  );
}
