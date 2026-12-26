import { describe, expect, it } from 'vitest';
import { CATALOG_FILE_COLUMNS, CATALOG_FILE_FORMAT, catalogFileText } from './catalogFile';
import { CATALOG_KEY_RECIPE } from './catalogRow';

// Every record here is made up; none is a row of a data file. Each id and
// checksum was made with Python's uuid.uuid5 from the text shown beside it,
// and each search key was folded by hand, as in catalogRow.test.ts.

const ZETA = {
  brandName: 'Zeta-Fix Plus',
  genericName: 'Paracetamol + Caffeine',
  manufacturer: 'Example Pharma Ltd.',
  strength: '500 mg',
  dosageForm: 'Tablet',
  packSize: 'strip',
};
const YOTA = {
  brandName: 'Yota',
  genericName: null,
  manufacturer: null,
  strength: null,
  dosageForm: null,
  packSize: null,
};

const HEADER_OF_TWO =
  '{"format":1,"source":"made-up","sourceVersion":"7","rows":2,"keyRecipe":2,' +
  '"columns":["id","brandName","genericName","manufacturer","strength","dosageForm","packSize","searchKey","rowChecksum"]}';
// id: uuid5 of "jeta fix plus|500 mg|tablet|example farma ltd"
// checksum: uuid5 of the nine fields as written, second names empty, joined by NUL
const ZETA_LINE =
  '["24c34362-2993-5837-9344-098a84b82c4b","Zeta-Fix Plus","Paracetamol + Caffeine","Example Pharma Ltd.",' +
  '"500 mg","Tablet","strip",' +
  '"jeta fix plus paracetamol cafeine example farma ltd 500 mg tablet 500mg jetafixplus",' +
  '"12015c5a-f6f3-5513-8dd8-b49470fdff31"]';
// id: uuid5 of "iota|||" (the app folds y to i)
const YOTA_LINE =
  '["1a4fb4fc-5ea6-5fb7-9933-ec373327a179","Yota",null,null,null,null,null,"iota",' +
  '"f2f25091-907b-54cd-8895-e86b953cd9ad"]';

function fileOf(records: Parameters<typeof catalogFileText>[0]['records']): string {
  return catalogFileText({ source: 'made-up', sourceVersion: '7', records });
}

describe('catalogFileText', () => {
  it('writes a header line, then one line for each record in the order given, each ending in a line feed', () => {
    expect(fileOf([ZETA, YOTA])).toBe(`${HEADER_OF_TWO}\n${ZETA_LINE}\n${YOTA_LINE}\n`);
  });

  it('names in the header the format, the key recipe and the columns this app writes', () => {
    const header = JSON.parse(fileOf([YOTA]).split('\n')[0] ?? '') as Record<string, unknown>;

    expect(header).toEqual({
      format: CATALOG_FILE_FORMAT,
      source: 'made-up',
      sourceVersion: '7',
      rows: 1,
      keyRecipe: CATALOG_KEY_RECIPE,
      columns: [...CATALOG_FILE_COLUMNS],
    });
  });

  it('writes letters outside ASCII as they are, and a quote with a backslash', () => {
    const quoted = { ...YOTA, brandName: 'Zeta 5" Plus', packSize: 'পাতা' };

    // id: uuid5 of "jeta 5 plus|||"
    expect(fileOf([quoted]).split('\n')[1]).toBe(
      '["2a25b8f2-61a5-58b5-8f38-b7699d927c74","Zeta 5\\" Plus",null,null,null,null,"পাতা",' +
        '"jeta 5 plus jeta5plus","2ed4ecd1-eb83-5cdd-87c7-0ad0dc7f06c4"]',
    );
  });

  it('keeps a record on one line when its text holds a line break', () => {
    const broken = { ...YOTA, brandName: 'Zeta\nPlus' };

    // id: uuid5 of "jeta plus|||"
    expect(fileOf([broken, YOTA]).split('\n')).toEqual([
      expect.stringContaining('"rows":2'),
      '["b995c681-2c7b-5f64-9447-66eadc273db0","Zeta\\nPlus",null,null,null,null,null,' +
        '"jeta plus jetaplus","f3971d18-c57f-5927-9a76-db38d8d56916"]',
      YOTA_LINE,
      '',
    ]);
  });

  it('leaves the second names of a record out of the key and the checksum: the file has no column for them', () => {
    const withSecondNames = {
      ...ZETA,
      brandNameBn: 'Alt Brand',
      genericNameBn: 'Alt Generic',
      manufacturerBn: 'Alt Maker',
    };

    expect(fileOf([withSecondNames]).split('\n')[1]).toBe(ZETA_LINE);
  });

  it('refuses a record that no search could find, and says which', () => {
    const unfindable = { ...YOTA, brandName: '...' };

    expect(() => fileOf([ZETA, unfindable])).toThrow(/Record 2 \("\.\.\."\)/);
  });

  it('refuses two records with one id, and says which', () => {
    const sameProductSpeltAnotherWay = { ...ZETA, brandName: 'ZETA FIX PLUS' };

    expect(() => fileOf([YOTA, ZETA, sameProductSpeltAnotherWay])).toThrow(
      /Records 2 and 3 \("Zeta-Fix Plus", "ZETA FIX PLUS"\) have one id/,
    );
  });
});
