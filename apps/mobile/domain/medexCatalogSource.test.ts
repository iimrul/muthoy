import { describe, expect, it } from 'vitest';
import { normalizeDosageForm } from './dosageForm';
import { medexCatalogRecords } from './medexCatalogSource';

// Every row here is made up. None is a row of the real file, which is never
// committed. The rule numbers are those of
// docs/plans/medicine-catalog-load-plan-2026-12-26.md, step 1.

const HEADER = [
  'brand id', 'brand name', 'type', 'slug', 'dosage form', 'generic',
  'strength', 'manufacturer', 'package container', 'Package Size',
];

type SourceRow = Record<string, string>;

function source(over: SourceRow = {}): SourceRow {
  return {
    'brand id': '1',
    'brand name': 'Zeta',
    type: 'allopathic',
    slug: 'zeta-tablet-500-mg',
    'dosage form': 'Tablet',
    generic: 'Zefadroxil',
    strength: '500 mg',
    manufacturer: 'Example Pharma Ltd.',
    'package container': "Unit Price: ৳ 2.00,(100's pack: ৳ 200.00),",
    'Package Size': '',
    ...over,
  };
}

function cell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** CSV text shaped like the real file: a header line, CRLF line ends. */
function csv(rows: readonly SourceRow[], header: readonly string[] = HEADER): string {
  const lines = [header, ...rows.map((row) => header.map((name) => row[name] ?? ''))];
  return lines.map((line) => line.map(cell).join(',')).join('\r\n') + '\r\n';
}

function recordsOf(rows: readonly SourceRow[]) {
  return medexCatalogRecords(csv(rows)).records;
}

function countsOf(rows: readonly SourceRow[]) {
  return medexCatalogRecords(csv(rows)).counts;
}

describe('reading the file', () => {
  it('finds a column by its name, wherever it stands', () => {
    const shuffled = [...HEADER].reverse();

    const { records } = medexCatalogRecords(csv([source()], shuffled));

    expect(records[0]).toMatchObject({ brandName: 'Zeta', strength: '500 mg', packSize: 'piece' });
  });

  it('reads a quoted cell with commas and doubled quotes as one cell', () => {
    const [record] = recordsOf([source({ generic: 'Zefadroxil, "micronised"' })]);

    expect(record?.genericName).toBe('Zefadroxil, "micronised"');
  });

  it('takes a double quote inside an unquoted cell as it is written', () => {
    const text = csv([source()]).replace(',Zeta,', ',Zeta 5" Plus,');

    expect(medexCatalogRecords(text).records[0]?.brandName).toBe('Zeta 5" Plus');
  });

  it('keeps a line break inside a quoted cell in that cell, and still counts the lines', () => {
    const broken = source({ generic: 'Zefadroxil\r\nmicronised' });

    // The header is line 1 and the first row takes lines 2 and 3.
    expect(recordsOf([broken])[0]?.genericName).toBe('Zefadroxil micronised');
    expect(() => recordsOf([broken, source({ 'brand name': '' })])).toThrow(/Line 4\b/);
  });

  it('reads CRLF, LF and a missing last line end alike, leaving no stray character in a cell', () => {
    // "strength" stands last here, so a line end left in a cell would show.
    const header = [...HEADER.filter((name) => name !== 'strength'), 'strength'];
    const crlf = csv([source(), source({ 'brand name': 'Yota' })], header);

    for (const text of [crlf, crlf.replace(/\r\n/g, '\n'), crlf.replace(/\r\n$/, '')]) {
      const { records, counts } = medexCatalogRecords(text);

      expect(records.map((record) => record.strength)).toEqual(['500 mg', '500 mg']);
      expect(counts).toMatchObject({ sourceRows: 2, cellsTidied: 0 });
    }
  });

  it('refuses an empty file', () => {
    expect(() => medexCatalogRecords('')).toThrow(/empty/);
  });

  it('refuses a file that lacks a column it needs', () => {
    const withoutSlug = HEADER.filter((name) => name !== 'slug');

    expect(() => medexCatalogRecords(csv([source()], withoutSlug))).toThrow(/"slug"/);
  });

  it('refuses a row with too few or too many cells, and says which line', () => {
    const text = csv([source(), source({ 'brand name': 'Yota' })]) + '3,Short row\r\n';

    expect(() => medexCatalogRecords(text)).toThrow(/Line 4 has 2 cells, the header has 10/);
  });

  it('refuses a quoted cell that never closes, and says which line', () => {
    const unclosed = csv([source({ 'package container': 'Price Unavailable' })]).replace(
      ',Zeta,',
      ',"Zeta,',
    );

    expect(() => medexCatalogRecords(unclosed)).toThrow(/Line 2\b.*never closes/);
  });
});

describe('rule 1: what is taken from a row', () => {
  it('takes brand, generic, strength, dosage form, maker and one unit word; nothing else', () => {
    expect(recordsOf([source()])).toEqual([
      {
        brandName: 'Zeta',
        genericName: 'Zefadroxil',
        manufacturer: 'Example Pharma Ltd.',
        strength: '500 mg',
        dosageForm: 'Tablet',
        packSize: 'piece',
      },
    ]);
  });

  it('refuses a row without a brand name, and says which line', () => {
    expect(() => recordsOf([source(), source({ 'brand name': '  ' })])).toThrow(/Line 3\b/);
  });

  it('counts the rows of the file', () => {
    expect(countsOf([source(), source({ 'brand name': 'Yota' })]).sourceRows).toBe(2);
  });
});

describe('rule 2: spaces', () => {
  it('turns a no-break space into a space, squeezes runs and trims the ends', () => {
    const untidy = source({
      'brand name': ' Zeta  Plus ',
      generic: 'Zefadroxil\u00a0+\u00a0Caffeine',
      manufacturer: 'Example Pharma Ltd. ',
      strength: '500 mg  +  65 mg',
      'dosage form': 'Tablet ',
    });

    const { records, counts } = medexCatalogRecords(csv([untidy]));

    expect(records[0]).toMatchObject({
      brandName: 'Zeta Plus',
      genericName: 'Zefadroxil + Caffeine',
      manufacturer: 'Example Pharma Ltd.',
      strength: '500 mg + 65 mg',
      dosageForm: 'Tablet',
    });
    expect(counts.cellsTidied).toBe(5);
  });

  it('stores an empty cell as null', () => {
    const [record] = recordsOf([
      source({ generic: '', strength: '   ', manufacturer: '', 'dosage form': '' }),
    ]);

    expect(record).toMatchObject({
      genericName: null,
      strength: null,
      manufacturer: null,
      dosageForm: null,
    });
  });
});

describe('rule 3: a percent strength the site rounded or padded is restored from the slug', () => {
  // The site keeps the true value as bare digits at the end of the slug, after
  // the brand and the dosage form.
  const cream = (strength: string, slug: string, over: SourceRow = {}): SourceRow =>
    source({
      'dosage form': 'Cream',
      strength,
      slug,
      'package container': '15 gm tube: ৳ 40.00',
      ...over,
    });

  it.each([
    // shown, slug digits, true value
    ['0.03%', '0025', '0.025%'], // a 5 rounds up
    ['0.02%', '0024', '0.024%'], // a 4 does not
    ['0.10%', '0095', '0.095%'], // the rounding carries
    ['1.00%', '0995', '0.995%'],
  ])('restores a rounded value: %s with slug digits %s is %s', (shown, digits, value) => {
    const { records, counts } = medexCatalogRecords(csv([cream(shown, `zetacream${digits}`)]));

    expect(records[0]?.strength).toBe(value);
    expect(counts).toMatchObject({ percentValuesRestored: 1, percentPaddingRemoved: 0 });
  });

  it.each([
    ['0.10%', '01', '0.1%'],
    ['2.00%', '2', '2%'],
    ['12.50%', '125', '12.5%'],
  ])('removes padding: %s with slug digits %s is %s', (shown, digits, value) => {
    const { records, counts } = medexCatalogRecords(csv([cream(shown, `zetacream${digits}`)]));

    expect(records[0]?.strength).toBe(value);
    expect(counts).toMatchObject({ percentValuesRestored: 0, percentPaddingRemoved: 1 });
  });

  it('restores a value whose cell rule 2 had to tidy first', () => {
    const { records, counts } = medexCatalogRecords(csv([cream(' 0.03% ', 'zetacream0025')]));

    expect(records[0]?.strength).toBe('0.025%');
    expect(counts).toMatchObject({ cellsTidied: 1, percentValuesRestored: 1 });
  });

  it('counts no repair for a tidied cell that already shows what the slug says', () => {
    const { records, counts } = medexCatalogRecords(csv([cream(' 0.25% ', 'zetacream025')]));

    expect(records[0]?.strength).toBe('0.25%');
    expect(counts).toMatchObject({ cellsTidied: 1, percentValuesRestored: 0, percentPaddingRemoved: 0 });
  });

  it('reads the brand and the form in the slug the way the site writes them', () => {
    // Spaces become hyphens, other signs are dropped, and nothing stands
    // between the brand and the form: "zeta-co-plus" + "eye-drops" + digits.
    const row = source({
      'brand name': 'Zeta & Co. Plus',
      'dosage form': 'Eye Drops',
      strength: '0.50%',
      slug: 'zeta-co-pluseye-drops05',
      'package container': '5 ml drop: ৳ 80.00',
    });

    expect(recordsOf([row])[0]?.strength).toBe('0.5%');
  });

  it.each([
    ['is not written as d.dd%', '500 mg', 'zetacream0025', '500 mg'],
    ['is not written as d.dd% (one decimal)', '0.5%', 'zetacream005', '0.5%'],
    ['has a slug that begins otherwise', '0.03%', 'yotacream0025', '0.03%'],
    ['has a slug tail that is not all digits', '0.03%', 'zetacream0025x', '0.03%'],
    ['has a slug with no digits at its end', '0.03%', 'zetacream', '0.03%'],
    ['has slug digits that no reading rounds to it', '0.03%', 'zetacream0045', '0.03%'],
    ['has slug digits that two readings fit', '0.00%', 'zetacream0000', '0.00%'],
    ['has slug digits that fit only as "00.25"', '0.25%', 'zetacream0025', '0.25%'],
    ['already says what the slug says', '0.25%', 'zetacream025', '0.25%'],
  ])('leaves a strength alone when it %s', (_why, strength, slug, expected) => {
    const { records, counts } = medexCatalogRecords(csv([cream(strength, slug)]));

    expect(records[0]?.strength).toBe(expected);
    expect(counts.percentValuesRestored + counts.percentPaddingRemoved).toBe(0);
  });
});

describe('rule 4: rows that are not for sale', () => {
  it('leaves out a row marked "Not for sale", written once or twice, in any capitals', () => {
    const { records, counts } = medexCatalogRecords(
      csv([
        source({ 'brand name': 'Kept' }),
        source({ 'brand name': 'Gone One', 'package container': 'Not for sale' }),
        source({ 'brand name': 'Gone Two', 'package container': 'Not for sale,Not for sale' }),
        source({ 'brand name': 'Gone Three', 'package container': ' NOT FOR SALE ' }),
      ]),
    );

    expect(records.map((record) => record.brandName)).toEqual(['Kept']);
    expect(counts.notForSaleRows).toBe(3);
  });

  it('keeps a row whose price is unavailable, without a unit', () => {
    const [record] = recordsOf([source({ 'package container': 'Price Unavailable' })]);

    expect(record).toMatchObject({ brandName: 'Zeta', packSize: null });
  });
});

describe('rule 5: the unit is one bare word from the first package label', () => {
  // The first package label is what stands before the first colon.
  it.each([
    // sold one by one
    ["Unit Price: ৳ 2.00,(100's pack: ৳ 200.00),", 'piece'],
    ['Each Suppository: ৳ 5.00', 'piece'],
    ['5 ml pre-filled oral applicator: ৳ 30.00', 'piece'],
    ['75 gm bar: ৳ 45.00', 'piece'],
    // containers
    ['100 ml bottle: ৳ 35.00', 'bottle'],
    ['100 ml botttle: ৳ 35.00', 'bottle'], // a slip of the source
    ['60 ml syrup: ৳ 45.00', 'bottle'],
    ['60 ml suspension: ৳ 45.00', 'bottle'],
    ['120 metered sprays: ৳ 250.00', 'bottle'],
    ['20 ml spray: ৳ 90.00', 'bottle'],
    ['15 gm tube: ৳ 40.00', 'tube'],
    ['30 gm gel: ৳ 60.00', 'tube'],
    ['5 ml vial: ৳ 120.00', 'vial'],
    ['2 ml ampoule: ৳ 25.00', 'ampoule'],
    ['5 gm sachet: ৳ 12.00', 'sachet'],
    ['1 ml pre-filled syringe: ৳ 300.00', 'syringe'],
    ['1 ml prefilled syringe: ৳ 300.00', 'syringe'],
    ['120 metered doses: ৳ 250.00', 'inhaler'],
    ['1 metered dose: ৳ 250.00', 'inhaler'],
    ['200 doses: ৳ 250.00', 'inhaler'],
    ['60 puffs: ৳ 250.00', 'inhaler'],
    ["10's strip: ৳ 50.00", 'strip'],
    ["10's blister: ৳ 50.00", 'strip'],
    ['(21 white+7 brown) tablet: ৳ 100.00', 'strip'],
    ['30 tablet: ৳ 90.00', 'strip'],
    ["1's can: ৳ 400.00", 'can'],
    ['100 gm jar: ৳ 80.00', 'jar'],
    ['50 gm pot: ৳ 80.00', 'jar'],
    // the app's own word for a pack
    ['1 pack: ৳ 30.00', 'packet'],
    // words the app does not know stay as they are
    ['3 ml cartridge: ৳ 400.00', 'cartridge'],
    ['3 ml Penfill: ৳ 500.00', 'cartridge'],
    ['3 ml pen: ৳ 900.00', 'pen'],
    ['3 ml FlexPen: ৳ 900.00', 'pen'],
    ['3 ml KwikPen: ৳ 900.00', 'pen'],
    ['3 ml BioPen: ৳ 900.00', 'pen'],
    ['3 ml PenSet: ৳ 900.00', 'pen'],
    ['3 ml FlexTouch: ৳ 900.00', 'pen'],
    ['100 ml bag: ৳ 60.00', 'bag'],
    ['50 gm container: ৳ 60.00', 'container'],
    ['1 kit: ৳ 60.00', 'kit'],
    ['1 combipack: ৳ 60.00', 'kit'],
    // of two words, the more exact one wins
    ['3 ml pen cartridge: ৳ 400.00', 'cartridge'],
    ['1 kit pen: ৳ 900.00', 'pen'],
    ['(1 & 2) tablet kit: ৳ 100.00', 'kit'],
    // only the first label counts
    ['5 gm tube: ৳ 20.00,100 ml bottle: ৳ 55.00', 'tube'],
  ])('reads %j as "%s"', (container, expected) => {
    expect(recordsOf([source({ 'package container': container })])[0]?.packSize).toBe(expected);
  });

  it.each([
    ['500 ml solution: ৳ 90.00'], // a bottle or a bag, the label does not say
    ['10 capsule: ৳ 90.00'],
    ['Price Unavailable'],
    [''],
  ])('finds no unit in %j', (container) => {
    expect(recordsOf([source({ 'package container': container })])[0]?.packSize).toBeNull();
  });

  it('gives an eye, ear or nose drop the unit "drop", not "bottle" (founder, 2026-12-26)', () => {
    const { records, counts } = medexCatalogRecords(
      csv([
        source({ 'brand name': 'Zeta Eye', 'package container': '5 ml drop: ৳ 80.00' }),
        source({ 'brand name': 'Zeta Nose', 'package container': '10 ml drops: ৳ 60.00' }),
        source({ 'brand name': 'Zeta Syrup', 'package container': '100 ml bottle: ৳ 35.00' }),
      ]),
    );

    expect(records.map((record) => record.packSize)).toEqual(['drop', 'drop', 'bottle']);
    expect(counts.unitsFromDropLabel).toBe(2);
  });

  it('counts the records whose unit word the app does not know', () => {
    const counts = countsOf([
      source({ 'brand name': 'Zeta Bag', 'package container': '100 ml bag: ৳ 60.00' }),
      source({ 'brand name': 'Zeta Pen', 'package container': '3 ml FlexPen: ৳ 900.00' }),
      source({ 'brand name': 'Zeta Tube', 'package container': '15 gm tube: ৳ 40.00' }),
      source({ 'brand name': 'Zeta None', 'package container': 'Price Unavailable' }),
    ]);

    expect(counts.recordsWithUnitTheAppDoesNotKnow).toBe(2);
  });
});

describe('rule 6: three dosage labels gain a word the app knows', () => {
  it.each([
    ['Ophthalmic Solution', 'Ophthalmic Solution (Eye Drops)', 'drops'],
    ['IV Infusion', 'IV Infusion (Injection)', 'injection'],
    ['Oral Solution', 'Oral Solution (Syrup)', 'syrup'],
  ])('writes "%s" as "%s", which the app reads as %s', (label, written, form) => {
    const { records, counts } = medexCatalogRecords(csv([source({ 'dosage form': label })]));

    expect(records[0]?.dosageForm).toBe(written);
    expect(counts.dosageLabelsExtended).toBe(1);
    // Why the rule exists: the bare label names no form the app knows.
    expect(normalizeDosageForm(label)).toBe('other');
    expect(normalizeDosageForm(written)).toBe(form);
  });

  it.each([['Tablet'], ['Ophthalmic Suspension'], ['Oral Solution Drops'], ['IV Infusion Set']])(
    'leaves "%s" alone',
    (label) => {
      const { records, counts } = medexCatalogRecords(csv([source({ 'dosage form': label })]));

      expect(records[0]?.dosageForm).toBe(label);
      expect(counts.dosageLabelsExtended).toBe(0);
    },
  );
});

describe('rule 7: exact duplicates', () => {
  it('drops a row that repeats an earlier one in all six values', () => {
    const { records, counts } = medexCatalogRecords(
      csv([
        source({ 'brand id': '1', slug: 'zeta-one' }),
        source({ 'brand id': '2', slug: 'zeta-two', 'package container': 'Unit Price: ৳ 9.00' }),
      ]),
    );

    expect(records).toHaveLength(1);
    expect(counts).toMatchObject({ exactDuplicatesDropped: 1, groupsWithOneId: 0, rowsMergedAway: 0 });
  });
});

describe('rule 8: one record for each id the app would give', () => {
  it('empties the unit when the rows of one id disagree on it', () => {
    const { records, counts } = medexCatalogRecords(
      csv([
        source({ 'dosage form': 'Syrup', 'package container': '100 ml bottle: ৳ 35.00' }),
        source({ 'dosage form': 'Syrup', 'package container': 'Price Unavailable' }),
      ]),
    );

    expect(records).toEqual([
      {
        brandName: 'Zeta',
        genericName: 'Zefadroxil',
        manufacturer: 'Example Pharma Ltd.',
        strength: '500 mg',
        dosageForm: 'Syrup',
        packSize: null,
      },
    ]);
    expect(counts).toMatchObject({
      exactDuplicatesDropped: 0,
      groupsWithOneId: 1,
      rowsMergedAway: 1,
      unitsEmptiedByDisagreement: 1,
      genericsEmptiedByDisagreement: 0,
    });
  });

  it('empties the generic when the rows of one id disagree on it', () => {
    const { records, counts } = medexCatalogRecords(
      csv([source({ generic: 'Zefadroxil' }), source({ generic: 'Zefixime' })]),
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ brandName: 'Zeta', genericName: null, packSize: 'piece' });
    expect(counts).toMatchObject({
      groupsWithOneId: 1,
      rowsMergedAway: 1,
      unitsEmptiedByDisagreement: 0,
      genericsEmptiedByDisagreement: 1,
    });
  });

  it.each([
    // To the app each pair is one product: it folds y to i, capitals down and
    // a full stop away.
    ['brand name', 'brandName', 'Zyta', 'Zita'],
    ['manufacturer', 'manufacturer', 'Example Pharma Ltd.', 'Example Pharma Ltd'],
    ['dosage form', 'dosageForm', 'Tablet', 'tablet'],
    ['strength', 'strength', '500 mg', '500 MG'],
  ])(
    'keeps the first spelling when two rows differ only in how the %s is written',
    (column, field, first, second) => {
      const { records, counts } = medexCatalogRecords(
        csv([source({ [column]: first }), source({ [column]: second })]),
      );

      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({ [field]: first });
      expect(counts).toMatchObject({
        exactDuplicatesDropped: 0,
        groupsWithOneId: 1,
        rowsMergedAway: 1,
        unitsEmptiedByDisagreement: 0,
        genericsEmptiedByDisagreement: 0,
      });
    },
  );

  it('merges three rows of one id into one record, and sees a disagreement in the third', () => {
    // Capitals do not change the id. ("500mg" would: the app reads it as
    // another strength than "500 mg".)
    const { records, counts } = medexCatalogRecords(
      csv([
        source({ strength: '500 mg' }),
        source({ strength: '500 MG' }),
        source({ strength: '500 Mg', generic: 'Other' }),
      ]),
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ strength: '500 mg', genericName: null, packSize: 'piece' });
    expect(counts).toMatchObject({
      groupsWithOneId: 1,
      rowsMergedAway: 2,
      unitsEmptiedByDisagreement: 0,
      genericsEmptiedByDisagreement: 1,
      records: 1,
    });
  });

  it('keeps two records when the app reads the strengths as different', () => {
    const counts = countsOf([source({ strength: '500 mg' }), source({ strength: '500mg' })]);

    expect(counts).toMatchObject({ groupsWithOneId: 0, rowsMergedAway: 0, records: 2 });
  });
});

describe('rule 9: the same input gives the same records in the same order', () => {
  const rows = [
    source({ 'brand name': 'Yota' }),
    source({ 'brand name': 'Zeta' }),
    source({ 'brand name': 'Alfa' }),
    source({ 'brand name': 'Zeta', 'package container': 'Price Unavailable' }),
  ];

  it('keeps the order of the file, each id at the place of its first row', () => {
    expect(recordsOf(rows).map((record) => record.brandName)).toEqual(['Yota', 'Zeta', 'Alfa']);
  });

  it('counts the records it returns', () => {
    expect(countsOf(rows).records).toBe(3);
  });
});

describe('what the counts cover', () => {
  // A row that is not for sale is left out before any other rule looks at it,
  // so every other count is about rows that are kept.
  const drip = (container: string): SourceRow =>
    source({
      'brand name': 'Zeta  Drip',
      'dosage form': 'IV Infusion',
      strength: '0.90%',
      slug: 'zeta-dripiv-infusion09',
      'package container': container,
    });

  it('counts a row that is kept under every rule that changed it', () => {
    expect(countsOf([drip('500 ml bag: ৳ 90.00')])).toEqual({
      sourceRows: 1,
      notForSaleRows: 0,
      cellsTidied: 1,
      percentValuesRestored: 0,
      percentPaddingRemoved: 1,
      unitsFromDropLabel: 0,
      dosageLabelsExtended: 1,
      exactDuplicatesDropped: 0,
      groupsWithOneId: 0,
      rowsMergedAway: 0,
      unitsEmptiedByDisagreement: 0,
      genericsEmptiedByDisagreement: 0,
      recordsWithUnitTheAppDoesNotKnow: 1,
      records: 1,
    });
  });

  it('counts the same row only as left out when it is not for sale', () => {
    expect(countsOf([drip('Not for sale')])).toEqual({
      sourceRows: 1,
      notForSaleRows: 1,
      cellsTidied: 0,
      percentValuesRestored: 0,
      percentPaddingRemoved: 0,
      unitsFromDropLabel: 0,
      dosageLabelsExtended: 0,
      exactDuplicatesDropped: 0,
      groupsWithOneId: 0,
      rowsMergedAway: 0,
      unitsEmptiedByDisagreement: 0,
      genericsEmptiedByDisagreement: 0,
      recordsWithUnitTheAppDoesNotKnow: 0,
      records: 0,
    });
  });
});
