// One owner's pharmacies, together (founder, 2026-12-15): "the same owner has
// several shops in one app on the Ultra plan, but the admin panel shows every
// shop separately, which it should not."
//
// The grouping, the fixed order (closed pharmacies after the open ones), the
// "+N more" preview and the jump "+N more" makes on the owner page are pure,
// so they are pinned here; app/ownerGrouping.contract.test.tsx renders the
// pages.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { scrollToHashTarget, type HashView } from '../components/accounts/ScrollToHash';
import {
  OWNER_ROW_PHARMACY_LIMIT,
  filterAccountList,
  previewList,
} from './adminAccountsPresentation';
import {
  countOwners,
  groupShopsByOwner,
  orderOwnerPharmacies,
  summarizeAccounts,
  type AccountRow,
  type ShopRow,
} from './adminViews';

const OWNER_A = 'ba000000-0000-4000-8000-00000000000a';
const OWNER_B = 'ba000000-0000-4000-8000-00000000000b';
const MAIN = '7b000000-0000-4000-8000-000000000001';
const SECOND = '7b000000-0000-4000-8000-000000000002';
const THIRD = '7b000000-0000-4000-8000-000000000003';
const LONE = '7b000000-0000-4000-8000-000000000009';

function shop(id: string, name: string, billingAccountId: string | null, createdAt: string): ShopRow {
  return {
    id,
    name,
    phone: '+8801700000000',
    createdAt,
    plan: 'ultra',
    commercialStatus: 'active',
    commercialReason: null,
    archivedAt: null,
    billingAccountId,
  };
}

function account(id: string, primaryShopId: string, createdAt: string): AccountRow {
  return { id, principalOwnerUserId: 'owner-' + id, primaryShopId, launchTrialGrantedAt: null, createdAt };
}

// The shop read is newest first; the main pharmacy is NOT the newest here on
// purpose, so a list that kept the read order would put it last.
const OWNER_A_SHOPS = [
  shop(THIRD, 'Mirpur Branch', OWNER_A, '2026-11-20T06:00:00.000Z'),
  shop(SECOND, 'Gulshan Branch', OWNER_A, '2026-10-05T06:00:00.000Z'),
  shop(MAIN, 'Banani Pharmacy', OWNER_A, '2026-09-01T06:00:00.000Z'),
];
const NO_OWNER_SHOP = shop(LONE, 'Lone Pharmacy', null, '2026-12-01T06:00:00.000Z');

describe('summarizeAccounts: one row per owner, naming every pharmacy', () => {
  const summaries = summarizeAccounts({
    accounts: [
      account(OWNER_A, MAIN, '2026-09-01T06:00:00.000Z'),
      account(OWNER_B, 'missing-shop', '2026-12-02T06:00:00.000Z'),
    ],
    shops: [NO_OWNER_SHOP, ...OWNER_A_SHOPS],
    memberships: [],
    entitlements: [],
  });

  test('an owner with three pharmacies is ONE summary that names all three, the main one first', () => {
    const owner = summaries.find((summary) => summary.id === OWNER_A);

    expect(summaries.filter((summary) => summary.id === OWNER_A)).toHaveLength(1);
    expect(owner?.pharmacies.map((pharmacy) => pharmacy.name)).toEqual([
      'Banani Pharmacy',
      'Gulshan Branch',
      'Mirpur Branch',
    ]);
    expect(owner?.pharmacies.map((pharmacy) => pharmacy.id)).toEqual([MAIN, SECOND, THIRD]);
    // The count and the list come from the same group, so they cannot disagree.
    expect(owner?.shopCount).toBe(3);
  });

  test('a pharmacy with no owner account is in no owner\'s list', () => {
    const named = summaries.flatMap((summary) => summary.pharmacies.map((pharmacy) => pharmacy.id));

    expect(named).not.toContain(LONE);
    expect(named).toHaveLength(3);
  });

  test('an owner whose pharmacies are not in the read has an empty list and a zero count', () => {
    const owner = summaries.find((summary) => summary.id === OWNER_B);

    expect(owner?.pharmacies).toEqual([]);
    expect(owner?.shopCount).toBe(0);
    expect(owner?.primaryShopName).toBe('—');
  });

  test('the owners themselves keep their order: newest account first', () => {
    expect(summaries.map((summary) => summary.id)).toEqual([OWNER_B, OWNER_A]);
  });
});

describe('orderOwnerPharmacies: one fixed order, whatever order the rows came in', () => {
  const expected = [MAIN, SECOND, THIRD];
  const permutations = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];

  test.each(permutations)('rows in the order %i %i %i give the same list', (first, second, third) => {
    const rows = [OWNER_A_SHOPS[first], OWNER_A_SHOPS[second], OWNER_A_SHOPS[third]].filter(
      (row): row is ShopRow => row !== undefined,
    );

    expect(orderOwnerPharmacies(rows, MAIN).map((row) => row.id)).toEqual(expected);
  });

  test('the main pharmacy leads even when it joined last', () => {
    const rows = [
      shop(SECOND, 'Older', OWNER_A, '2026-01-01T06:00:00.000Z'),
      shop(MAIN, 'Main, newest', OWNER_A, '2026-12-01T06:00:00.000Z'),
    ];

    expect(orderOwnerPharmacies(rows, MAIN).map((row) => row.id)).toEqual([MAIN, SECOND]);
  });

  test('without a main pharmacy among them: oldest first, then by id on the same instant', () => {
    const rows = [
      shop(THIRD, 'C', OWNER_A, '2026-10-01T06:00:00.000Z'),
      shop(SECOND, 'B', OWNER_A, '2026-10-01T06:00:00.000Z'),
      shop(MAIN, 'A', OWNER_A, '2026-11-01T06:00:00.000Z'),
    ];

    expect(orderOwnerPharmacies(rows, null).map((row) => row.id)).toEqual([SECOND, THIRD, MAIN]);
  });

  test('a date that does not parse goes after every readable one', () => {
    const rows = [
      shop(SECOND, 'Unreadable', OWNER_A, 'not a date'),
      shop(THIRD, 'Readable', OWNER_A, '2026-10-01T06:00:00.000Z'),
    ];

    expect(orderOwnerPharmacies(rows, null).map((row) => row.id)).toEqual([THIRD, SECOND]);
  });

  test('the input is left as it was', () => {
    const rows = [...OWNER_A_SHOPS];
    orderOwnerPharmacies(rows, MAIN);

    expect(rows.map((row) => row.id)).toEqual([THIRD, SECOND, MAIN]);
  });
});

describe('a closed pharmacy (archived_at set) comes after the open ones', () => {
  const CLOSED_AT = '2026-12-01T06:00:00.000Z';
  const closed = (row: ShopRow): ShopRow => ({ ...row, archivedAt: CLOSED_AT });

  test('a closed branch goes after every open one, however early it joined', () => {
    const rows = OWNER_A_SHOPS.map((row) => (row.id === SECOND ? closed(row) : row));

    expect(orderOwnerPharmacies(rows, MAIN).map((row) => row.id)).toEqual([MAIN, THIRD, SECOND]);
  });

  test('a closed MAIN pharmacy goes after the open ones too; among the closed it still leads', () => {
    const mainClosed = OWNER_A_SHOPS.map((row) => (row.id === MAIN ? closed(row) : row));
    expect(orderOwnerPharmacies(mainClosed, MAIN).map((row) => row.id)).toEqual([SECOND, THIRD, MAIN]);

    const allClosed = OWNER_A_SHOPS.map(closed);
    expect(orderOwnerPharmacies(allClosed, MAIN).map((row) => row.id)).toEqual([MAIN, SECOND, THIRD]);
  });

  test('summarizeAccounts says when each pharmacy closed, in that order, and still counts it', () => {
    const [summary] = summarizeAccounts({
      accounts: [account(OWNER_A, MAIN, '2026-09-01T06:00:00.000Z')],
      shops: OWNER_A_SHOPS.map((row) => (row.id === SECOND ? closed(row) : row)),
      memberships: [],
      entitlements: [],
    });

    expect(summary?.pharmacies).toEqual([
      { id: MAIN, name: 'Banani Pharmacy', archivedAt: null },
      { id: THIRD, name: 'Mirpur Branch', archivedAt: null },
      { id: SECOND, name: 'Gulshan Branch', archivedAt: CLOSED_AT },
    ]);
    expect(summary?.shopCount).toBe(3);
  });
});

describe('groupShopsByOwner and countOwners', () => {
  const shops = [
    ...OWNER_A_SHOPS,
    NO_OWNER_SHOP,
    shop('7b000000-0000-4000-8000-000000000004', 'Uttara Care', OWNER_B, '2026-12-03T06:00:00.000Z'),
  ];

  test('groups by owner account and leaves the unlinked pharmacy out', () => {
    const groups = groupShopsByOwner(shops);

    expect([...groups.keys()].sort()).toEqual([OWNER_A, OWNER_B]);
    expect(groups.get(OWNER_A)?.map((row) => row.id)).toEqual([THIRD, SECOND, MAIN]);
    expect(groups.get(OWNER_B)).toHaveLength(1);
  });

  test('counts each owner once, however many pharmacies they have, and nobody for an unlinked pharmacy', () => {
    expect(countOwners(shops)).toBe(2);
    expect(countOwners(OWNER_A_SHOPS)).toBe(1);
    expect(countOwners([NO_OWNER_SHOP])).toBe(0);
    expect(countOwners([])).toBe(0);
  });
});

describe('previewList: the first three names, then "+N more"', () => {
  const names = ['A', 'B', 'C', 'D', 'E'];

  test('three is the owner row\'s limit', () => {
    expect(OWNER_ROW_PHARMACY_LIMIT).toBe(3);
  });

  test('five pharmacies show three and leave two for "+2 more"', () => {
    expect(previewList(names)).toEqual({ shown: ['A', 'B', 'C'], moreCount: 2 });
  });

  test('three or fewer show them all and nothing more', () => {
    expect(previewList(names.slice(0, 3))).toEqual({ shown: ['A', 'B', 'C'], moreCount: 0 });
    expect(previewList(names.slice(0, 1))).toEqual({ shown: ['A'], moreCount: 0 });
    expect(previewList([])).toEqual({ shown: [], moreCount: 0 });
  });

  test('four show three and "+1 more", in the order given', () => {
    expect(previewList(['D', 'A', 'C', 'B'])).toEqual({ shown: ['D', 'A', 'C'], moreCount: 1 });
  });

  test('a limit that is not a positive whole number shows nothing and counts all as more', () => {
    expect(previewList(names, 0)).toEqual({ shown: [], moreCount: 5 });
    expect(previewList(names, -2)).toEqual({ shown: [], moreCount: 5 });
    expect(previewList(names, Number.NaN)).toEqual({ shown: [], moreCount: 5 });
    expect(previewList(names, 2.9)).toEqual({ shown: ['A', 'B'], moreCount: 3 });
  });
});

describe('the owner list search finds an owner by ANY of their pharmacies', () => {
  const NOW = Date.parse('2026-12-15T06:00:00.000Z');
  const owners = [
    {
      tier: 'ultra',
      primaryShopName: 'Banani Pharmacy',
      pharmacies: [{ name: 'Banani Pharmacy' }, { name: 'Gulshan Branch' }, { name: 'Mirpur Branch' }],
      accessEndsAt: null,
    },
    { tier: 'free', primaryShopName: 'Uttara Care', pharmacies: [{ name: 'Uttara Care' }], accessEndsAt: null },
  ];
  const search = (text: string) =>
    filterAccountList(owners, 'all', text, NOW).map((owner) => owner.primaryShopName);

  test('a branch name finds its owner, once', () => {
    expect(search('mirpur')).toEqual(['Banani Pharmacy']);
    expect(search('Branch')).toEqual(['Banani Pharmacy']);
  });

  test('the main pharmacy name still finds the owner, and an empty search keeps everyone', () => {
    expect(search('uttara')).toEqual(['Uttara Care']);
    expect(search('')).toEqual(['Banani Pharmacy', 'Uttara Care']);
    expect(search('Sylhet')).toEqual([]);
  });

  test('a row without the pharmacies field is searched by its main pharmacy name, as before', () => {
    const plain = [{ tier: 'pro', primaryShopName: 'Gulshan Drugs', accessEndsAt: null }];

    expect(filterAccountList(plain, 'all', 'gulshan', NOW)).toHaveLength(1);
    expect(filterAccountList(plain, 'all', 'branch', NOW)).toHaveLength(0);
  });
});

describe('the "+N more" jump: the owner page opens at the owner\'s pharmacies', () => {
  // The owner page streams in behind its loading screen, so the browser's own
  // jump to "#pharmacies" found nothing and the page opened at its top
  // (2026-12-15). components/accounts/ScrollToHash.tsx makes the jump once the
  // card is there.

  /** A stand-in for `window`: an address and the elements on the page, recording each jump. */
  function page(hash: string, ids: readonly string[]) {
    const jumps: { id: string; options: ScrollIntoViewOptions | undefined }[] = [];
    const view: HashView = {
      location: { hash },
      document: {
        // Only scrollIntoView: a call to focus() or anything else would throw here.
        getElementById: (id) =>
          ids.includes(id)
            ? {
                scrollIntoView: (options) => {
                  jumps.push({ id, options });
                },
              }
            : null,
      },
    };
    return { view, jumps };
  }

  test('the address names the card: one jump, at once, to its top, the keyboard focus left alone', () => {
    const { view, jumps } = page('#pharmacies', ['give-plan', 'pharmacies']);

    expect(scrollToHashTarget('pharmacies', view)).toBe(true);
    // "instant", never "smooth": nothing glides, whatever the reader's motion setting.
    expect(jumps).toEqual([{ id: 'pharmacies', options: { block: 'start', behavior: 'instant' } }]);
  });

  test('no jump without that exact address, or before the card is on the page', () => {
    const cases: readonly (readonly [string, readonly string[]])[] = [
      ['', ['pharmacies']],
      ['#give-plan', ['pharmacies', 'give-plan']],
      ['#Pharmacies', ['pharmacies']],
      ['#pharmacies-more', ['pharmacies']],
      ['pharmacies', ['pharmacies']],
      ['#pharmacies', []],
    ];
    for (const [hash, ids] of cases) {
      const { view, jumps } = page(hash, ids);

      expect(scrollToHashTarget('pharmacies', view), JSON.stringify(hash)).toBe(false);
      expect(jumps).toEqual([]);
    }
  });

  test('it stays a client file that imports only React: no data, no dictionary, no server module', () => {
    const source = readFileSync(join(import.meta.dirname, '../components/accounts/ScrollToHash.tsx'), 'utf8');

    expect(source.startsWith("'use client';")).toBe(true);
    expect([...source.matchAll(/^import[^;]*from\s+'([^']+)'/gm)].map((match) => match[1])).toEqual(['react']);
  });
});
