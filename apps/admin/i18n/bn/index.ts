// The Bengali dictionary, merged from one file per area so two people (or two
// agents) working on different pages never edit the same file.
//
// RULES, each one checked by lib/adminI18n.test.ts:
//   - the key is the exact English sentence passed to `t(...)`;
//   - no value is empty;
//   - a value carries exactly the `{placeholders}` its key carries;
//   - digits are Latin 0-9, never Bengali numerals;
//   - the same English key has the same Bengali everywhere. If a sentence is
//     already in `common.ts`, do not repeat it in an area file.

import { accounts } from './accounts';
import { billing } from './billing';
import { common } from './common';
import { control } from './control';
import { dashboard } from './dashboard';
import { insight } from './insight';
import { medicines } from './medicines';
import { pharmacies } from './pharmacies';
import { revenue } from './revenue';
import { shell } from './shell';
import { support } from './support';

export type BengaliArea = Readonly<Record<string, string>>;

/** Every area file, by name. `common` and `shell` first: they win a tie. */
export const BN_AREAS: Readonly<Record<string, BengaliArea>> = {
  common,
  shell,
  dashboard,
  pharmacies,
  medicines,
  accounts,
  billing,
  revenue,
  insight,
  support,
  control,
};

function mergeAreas(areas: Readonly<Record<string, BengaliArea>>): ReadonlyMap<string, string> {
  const merged = new Map<string, string>();
  for (const area of Object.values(areas)) {
    for (const [english, bengali] of Object.entries(area)) {
      if (!merged.has(english)) merged.set(english, bengali);
    }
  }
  return merged;
}

/** English sentence -> Bengali sentence. A Map, so `constructor` is not a key. */
export const BN_DICTIONARY: ReadonlyMap<string, string> = mergeAreas(BN_AREAS);
