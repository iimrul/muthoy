import { describe, expect, it } from 'vitest';
import { CATALOG_KEY_RECIPE, catalogRowId, prepareCatalogRow } from './catalogRow';

// Every expected value in this file comes from outside the code under test.
// The names were folded by hand with the rules of packages/utils/src/bengali.ts
// (lower case, punctuation to spaces, z -> j, ph -> f, a doubled letter to
// one), and each UUID was made with Python's uuid.uuid5 from the text shown
// beside it. The product is made up; it is not a row of any data file. The
// three "second name" fields hold plain letters here so that the test does not
// lean on the Bangla letter table.

const FULL = {
  brandName: 'Zeta-Fix Plus',
  brandNameBn: 'Alt Brand',
  genericName: 'Paracetamol + Caffeine',
  genericNameBn: 'Alt Generic',
  manufacturer: 'Example Pharma Ltd.',
  manufacturerBn: 'Alt Maker',
  strength: '500 mg',
  dosageForm: 'Tablet',
  packSize: 'strip',
};

// uuid5 of "jeta fix plus|500 mg|tablet|example farma ltd"
const FULL_ID = '24c34362-2993-5837-9344-098a84b82c4b';
// uuid5 of "jeta fix plus|||"
const BRAND_ONLY_ID = 'de64b051-1219-5646-a6ec-836a777a09ed';
// brand, second brand name, generic, second generic name, maker, second maker
// name, strength, dosage form, the strength without spaces, the brand without
// spaces or marks: each folded on its own, in this order, joined by a space
const FULL_KEY =
  'jeta fix plus alt brand paracetamol cafeine alt generic example farma ltd alt maker 500 mg tablet 500mg jetafixplus';

describe('catalogRowId', () => {
  it('hashes the folded brand, strength, dosage form and maker, and nothing else', () => {
    expect(catalogRowId(FULL)).toBe(FULL_ID);
  });

  it('gives one id to spellings that fold alike', () => {
    const sameProductSpeltAnotherWay = {
      brandName: 'ZETA FIX  PLUS',
      strength: '500 MG',
      dosageForm: 'tablet',
      manufacturer: 'Example Farma Ltd',
    };

    expect(catalogRowId(sameProductSpeltAnotherWay)).toBe(FULL_ID);
  });

  it('reads an absent, null or empty part as empty text', () => {
    expect(catalogRowId({ brandName: 'Zeta-Fix Plus' })).toBe(BRAND_ONLY_ID);
    expect(
      catalogRowId({ brandName: 'Zeta-Fix Plus', strength: null, dosageForm: null, manufacturer: null }),
    ).toBe(BRAND_ONLY_ID);
    expect(
      catalogRowId({ brandName: 'Zeta-Fix Plus', strength: '', dosageForm: '', manufacturer: '' }),
    ).toBe(BRAND_ONLY_ID);
  });

  it('keeps a letter on its own side of a field border', () => {
    // uuid5 of "ab|c||", then of "a|bc||"
    expect(catalogRowId({ brandName: 'ab', strength: 'c' })).toBe('d0a228fb-ac13-5fb7-96b4-78bc7486fff3');
    expect(catalogRowId({ brandName: 'a', strength: 'bc' })).toBe('4efd92a2-8d9f-5cc0-aa65-ccfe477683a0');
  });
});

describe('CATALOG_KEY_RECIPE', () => {
  it('is 3', () => {
    // A prepared catalogue file carries this number, and the phone refuses a
    // file made with another one. Whoever has to change an id, a search key or
    // a checksum that this file pins must raise the number in the same change.
    expect(CATALOG_KEY_RECIPE).toBe(3);
  });
});

describe('prepareCatalogRow', () => {
  it('returns the fields as written, with the id, search key and checksum', () => {
    expect(prepareCatalogRow(FULL)).toEqual({
      id: FULL_ID,
      brandName: 'Zeta-Fix Plus',
      brandNameBn: 'Alt Brand',
      genericName: 'Paracetamol + Caffeine',
      genericNameBn: 'Alt Generic',
      manufacturer: 'Example Pharma Ltd.',
      manufacturerBn: 'Alt Maker',
      strength: '500 mg',
      dosageForm: 'Tablet',
      packSize: 'strip',
      searchKey: FULL_KEY,
      // uuid5 of the nine fields as written, joined by the NUL character
      rowChecksum: '98d5a062-1749-5d4a-907b-163ef2ebf0ab',
    });
  });

  it('stores null for every field that is absent', () => {
    expect(prepareCatalogRow({ brandName: 'Zeta-Fix Plus' })).toEqual({
      id: BRAND_ONLY_ID,
      brandName: 'Zeta-Fix Plus',
      brandNameBn: null,
      genericName: null,
      genericNameBn: null,
      manufacturer: null,
      manufacturerBn: null,
      strength: null,
      dosageForm: null,
      packSize: null,
      searchKey: 'jeta fix plus jetafixplus',
      // uuid5 of the brand followed by eight NUL characters
      rowChecksum: 'f33b3cad-3031-5c08-9210-21756b3a761d',
    });
  });

  it('changes the checksum, and neither the id nor the key, when only the pack size changes', () => {
    const row = prepareCatalogRow({ ...FULL, packSize: 'bottle' });

    expect(row?.rowChecksum).toBe('d5915733-e049-5542-9a8b-367259610832');
    expect(row?.id).toBe(FULL_ID);
    expect(row?.searchKey).toBe(FULL_KEY);
  });

  it('reads the checksum fields in their written order', () => {
    // The same nine texts with the last two exchanged.
    const row = prepareCatalogRow({ ...FULL, dosageForm: 'strip', packSize: 'Tablet' });

    expect(row?.rowChecksum).toBe('bc314f36-467c-59dc-8057-7d0f097f8fa7');
  });

  it('does not repeat a name that folds like an earlier one', () => {
    const row = prepareCatalogRow({ brandName: 'Zeta-Fix Plus', brandNameBn: 'ZETA FIX PLUS' });

    expect(row?.searchKey).toBe('jeta fix plus jetafixplus');
  });

  it('adds the dosage form, so that "zeta syrup" can find the syrup', () => {
    const row = prepareCatalogRow({ brandName: 'Zeta', dosageForm: 'Syrup' });

    // The fold writes y as i, for the typed query as well as for the key.
    expect(row?.searchKey).toBe('jeta sirup');
  });

  it('adds the strength written without spaces, so that "500mg" finds "500 mg"', () => {
    const row = prepareCatalogRow({ brandName: 'Zeta', strength: '100 mg/5 ml' });

    expect(row?.searchKey).toBe('jeta 100 mg 5 ml 100mg 5ml');
  });

  it('adds the brand written without spaces or marks, so that "zclox" finds "Z-Clox"', () => {
    const row = prepareCatalogRow({ brandName: 'Z-Clox' });

    expect(row?.searchKey).toBe('j clox jclox');
  });

  it('folds the joined-up brand like typed text, so a doubled letter at the joint becomes one', () => {
    // "Zeta Alfa" joined up is "ZetaAlfa"; a person typing "zetaalfa" has it
    // folded to "jetalfa", so that is what the key must hold.
    const row = prepareCatalogRow({ brandName: 'Zeta Alfa' });

    expect(row?.searchKey).toBe('jeta alfa jetalfa');
  });

  it('ends the key of a brand with a mark in its joined-up spelling, also when another name reads the same', () => {
    // "Zeta-Fix" joined up is "zetafix", folded "jetafix", and so is the
    // generic. The search takes the last word of such a key for the joined-up
    // brand, so the word is written again; left out as a repeat, the key
    // would end in the dosage form.
    const row = prepareCatalogRow({ brandName: 'Zeta-Fix', genericName: 'Zetafix', dosageForm: 'Syrup' });

    expect(row?.searchKey).toBe('jeta fix jetafix sirup jetafix');
  });

  it('ends the key of a brand whose only mark is at its end in the brand again', () => {
    const row = prepareCatalogRow({ brandName: 'Zeta.', dosageForm: 'Syrup' });

    expect(row?.searchKey).toBe('jeta sirup jeta');
  });

  it('keeps a digit in the joined-up brand', () => {
    const row = prepareCatalogRow({ brandName: 'Zeta-3' });

    expect(row?.searchKey).toBe('jeta 3 jeta3');
  });

  it('writes no joined-up brand for a brand with no Latin letter or digit', () => {
    // A name in Bangla letters has no spelling as one Latin word. The search
    // reads the last word of a key as that spelling only for a brand that
    // holds a Latin letter or digit, and this is the other half of the rule.
    const row = prepareCatalogRow({ brandName: 'কমলা', dosageForm: 'Syrup' });

    expect(row?.searchKey).toBe('kmla sirup');
  });

  it('adds nothing for a strength and a brand that are already written joined up', () => {
    const row = prepareCatalogRow({ brandName: 'Zeta', strength: '500mg' });

    expect(row?.searchKey).toBe('jeta 500mg');
  });

  it('refuses a record that no search could find', () => {
    expect(prepareCatalogRow({ brandName: '---' })).toBeNull();
  });
});
