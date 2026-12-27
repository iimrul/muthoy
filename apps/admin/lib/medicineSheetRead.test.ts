import { describe, expect, it } from 'vitest';
import { QUICK_MS, processorMillis } from '../test/processorTime';
import { pharmacyTag } from './medicineSheetColumns';
import { MAX_SHEET_LINES, readMedicineSheet } from './medicineSheetRead';

const SHOP = { id: '7f3a19c2-1111-4222-8333-444455556666', name: 'Rahim Pharmacy' };
const EXAMPLE_COLUMNS = 'name,generic,batch_no,expiry_date,stock,purchase_price,sale_price';
const EXAMPLE = 'Example Medicine 500,Example Generic,EXAMPLE-1,12/31/2027,100,0.80,1.20';
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const sheet = (text: string) => {
  const result = readMedicineSheet(bytes(text));
  if (!result.ok) throw new Error('refused: ' + result.reason);
  return result;
};
const refusal = (input: Uint8Array): string => {
  const result = readMedicineSheet(input);
  return result.ok ? 'accepted' : result.reason;
};

describe('readMedicineSheet: what it accepts', () => {
  it('gives each line its cells by column and its number in the spreadsheet', () => {
    const result = sheet('name,stock,generic\r\nTEST-Napa,100,Paracetamol\r\n\r\nTEST-Seclo,20,Omeprazole\r\n');

    expect(result.headingLine).toBe(1);
    expect(result.lines).toEqual([
      { line: 2, cells: { name: 'TEST-Napa', stock: '100', generic: 'Paracetamol' }, extraCell: null },
      { line: 4, cells: { name: 'TEST-Seclo', stock: '20', generic: 'Omeprazole' }, extraCell: null },
    ]);
  });

  it('finds the headings under a title and a blank line', () => {
    const result = sheet('Rahim Pharmacy stock list,,\n,,\nMedicine Name,Company,Qty\nTEST-Napa,TEST Co,5\n');

    expect(result.headingLine).toBe(3);
    expect(result.lines).toEqual([
      { line: 4, cells: { name: 'TEST-Napa', manufacturer: 'TEST Co', stock: '5' }, extraCell: null },
    ]);
  });

  it('takes a one-column list of names as a sheet', () => {
    expect(sheet('ওষুধের নাম\nTEST-নাপা\n').lines).toEqual([
      { line: 2, cells: { name: 'TEST-নাপা' }, extraCell: null },
    ]);
  });

  it('keeps counting lines the way the spreadsheet does when a cell holds a line break', () => {
    const result = sheet('name,generic\n"TEST\nNapa",Paracetamol\nTEST-Seclo,Omeprazole\n');

    expect(result.lines.map((line) => line.line)).toEqual([2, 3]);
  });

  it('passes over blank lines, lines of spaces and the example line, but keeps its date as evidence', () => {
    const result = sheet(
      EXAMPLE_COLUMNS + '\n' + EXAMPLE + '\n  ,  , \nTEST-Napa,Paracetamol,B1,05/06/2028,5,1,2\n',
    );

    expect(result.lines.map((line) => line.line)).toEqual([4]);
    expect(result.dateSamples).toEqual(['12/31/2027', '05/06/2028']);
  });

  // Typed over with a real medicine, the example's line used to vanish without a word.
  it.each([
    ['its name', EXAMPLE.replace('Example Medicine 500', 'TEST-Napa')],
    ['its stock', EXAMPLE.replace(',100,', ',40,')],
    ['its price', EXAMPLE.replace('1.20', '1.50')],
    ['its batch number', EXAMPLE.replace('EXAMPLE-1', 'B77')],
  ])('keeps the example line once somebody changed %s', (_what, line) => {
    expect(sheet(EXAMPLE_COLUMNS + '\n' + line + '\n').lines.map((read) => read.line)).toEqual([2]);
  });

  it('knows the example however a spreadsheet writes its numbers, and those of the app’s own template', () => {
    const lines = [
      'Example Medicine 500,Example Generic,EXAMPLE-1,31/12/2027,100.00,0.8,1.2',
      'Napa 500mg,Paracetamol,EXAMPLE-1,2027-12-31,100,0.80,1.20',
      'Telmepress 20,Telmisartan,EXAMPLE-2,2027-06-30,50,6,8',
    ];

    expect(refusal(bytes(EXAMPLE_COLUMNS + '\n' + lines.join('\n') + '\n'))).toBe('empty');
  });

  // Read from the app's own file: a new example there must not become phantom tablets here.
  it('finds no medicine in the app’s own template while nobody filled it', async () => {
    const appTemplate = '../../mobile/domain/inventoryCsvTemplate';
    const { buildInventoryCsvTemplate } = await import(/* @vite-ignore */ appTemplate) as { buildInventoryCsvTemplate: () => string };

    expect(refusal(bytes(buildInventoryCsvTemplate()))).toBe('empty');
  });

  it.each([['a semicolon', ';'], ['a tab', '\t']])('reads a file whose cells are divided by %s', (_what, divider) => {
    const text = ['name', 'stock', 'sale_price'].join(divider) + '\n' + ['TEST-Napa, 500', '100', '1.20'].join(divider);

    expect(sheet(text).lines).toEqual([
      { line: 2, cells: { name: 'TEST-Napa, 500', stock: '100', sale_price: '1.20' }, extraCell: null },
    ]);
  });

  it('reads the strength when the sheet has a column for it', () => {
    expect(sheet('name,Strength,stock\nTEST-Napa,500 mg,5\n').lines[0]?.cells).toEqual({
      name: 'TEST-Napa', strength: '500 mg', stock: '5',
    });
  });

  it('is not put off by the thousands of blank cells a spreadsheet may add to every line', () => {
    const blank = ','.repeat(16_000);

    expect(sheet('name,stock' + blank + '\nTEST-Napa,5' + blank + '\n').lines).toEqual([
      { line: 2, cells: { name: 'TEST-Napa', stock: '5' }, extraCell: null },
    ]);
  });

  it('passes over a line that holds only its serial number', () => {
    expect(sheet('SL,name,stock\n1,TEST-Napa,5\n2,,\n3,,\n').lines.map((line) => line.line)).toEqual([2]);
  });

  it('points at the first cell of a line that has no heading above it', () => {
    const result = sheet('name,stock\nTEST-Napa,100,,extra,more\nTEST-Seclo,20,\n');

    expect(result.lines.map((line) => line.extraCell)).toEqual([{ letter: 'D', text: 'extra' }, null]);
  });

  it('looks for headings in the first 200 columns, and points at what stands further to the right', () => {
    const result = sheet('name' + ','.repeat(200) + 'stock\nTEST-Napa' + ','.repeat(200) + '5');

    expect(result.lines).toEqual([{ line: 2, cells: { name: 'TEST-Napa' }, extraCell: { letter: 'GS', text: '5' } }]);
  });

  it('gives every column it reads the letter the spreadsheet shows above it', () => {
    expect(sheet('SL,name,Notes,stock\n1,TEST-Napa,call back,5\n').letters).toEqual({ name: 'B', stock: 'D' });
    // After Z comes AA.
    expect(sheet(','.repeat(26) + 'name\n' + ','.repeat(26) + 'TEST-Napa\n').letters).toEqual({ name: 'AA' });
  });

  it("reads Excel's plain CSV, whose letters are not UTF-8", () => {
    const result = readMedicineSheet(new Uint8Array([...bytes('name,stock\nTEST-Caf'), 0xe9, ...bytes(',5\n')]));

    expect(result).toMatchObject({ ok: true, lines: [{ cells: { name: 'TEST-Café', stock: '5' } }] });
  });

  it('reads the pharmacy the sheet was made for', () => {
    expect(sheet('name,stock,' + pharmacyTag(SHOP) + '\nTEST-Napa,5,\n').madeFor).toEqual({
      name: 'Rahim Pharmacy', shopPrefix: '7f3a19c2',
    });
    expect(sheet('name,stock\nTEST-Napa,5\n').madeFor).toBeNull();
  });
});

// The first row alone gave every medicine its purchase price as its sale price.
describe('readMedicineSheet: headings on two rows', () => {
  it('reads “Buy” and “Sell” under “Price” as the two prices, and begins below them', () => {
    const result = sheet('SL,name,Stock,Price,\n,,,Buy,Sell\n1,TEST-Napa,10,8,12\n2,TEST-Seclo,20,4,6');

    expect(result.headingLine).toBe(1);
    expect(result.letters).toEqual({ name: 'B', stock: 'C', purchase_price: 'D', sale_price: 'E' });
    expect(result.lines).toEqual([
      { line: 3, cells: { name: 'TEST-Napa', stock: '10', purchase_price: '8', sale_price: '12' }, extraCell: null },
      { line: 4, cells: { name: 'TEST-Seclo', stock: '20', purchase_price: '4', sale_price: '6' }, extraCell: null },
    ]);
  });

  it('does not read a price whose second row it does not know, and says so', () => {
    const result = sheet('name,Stock,Price,\n,,Old,New\nTEST-Napa,10,8,12');

    expect(result.lines).toEqual([{ line: 3, cells: { name: 'TEST-Napa', stock: '10' }, extraCell: null }]);
    expect(result.unknownHeadings).toEqual([{ heading: 'Price Old', letter: 'C' }, { heading: 'Price New', letter: 'D' }]);
  });
});

describe('readMedicineSheet: headings it could not use', () => {
  it('lists an unknown heading only when something is written under it', () => {
    const result = sheet('name,Remarks,Notes\nTEST-Napa,,call back\n');

    expect(result.unknownHeadings).toEqual([{ heading: 'Notes', letter: 'C' }]);
  });

  it('lists a heading that counts packs apart from the unknown ones, and never reads it', () => {
    const result = sheet('name,Stock (strips),Box,MRP/Strip,Rack\nTEST-Napa,10,,120,A4\n');

    expect(result.packHeadings).toEqual([{ heading: 'Stock (strips)', letter: 'B' }, { heading: 'MRP/Strip', letter: 'D' }]);
    expect(result.unknownHeadings).toEqual([{ heading: 'Rack', letter: 'E' }]);
    expect(result.lines[0]?.cells).toEqual({ name: 'TEST-Napa' });
  });

  it('passes over the serial number and the pharmacy tag without a word', () => {
    const result = sheet('SL,name,' + pharmacyTag({ ...SHOP, name: 'Medicine Box' }) + '\n1,TEST-Napa,x\n');

    expect(result.unknownHeadings).toEqual([]);
    expect(result.packHeadings).toEqual([]);
  });

  it('uses the first of two columns for the same thing and names the other', () => {
    const result = sheet('name,Price,MRP\nTEST-Napa,10,12\n');

    expect(result.lines[0]?.cells.sale_price).toBe('10');
    expect(result.repeatedHeadings).toEqual([{ field: 'sale_price', heading: 'MRP', letter: 'C' }]);
  });

  it('uses the column that is filled in when the other one for the same thing is empty', () => {
    const result = sheet('name,Price,MRP\nTEST-Napa,,12\n');

    expect(result.lines[0]?.cells.sale_price).toBe('12');
    expect(result.letters.sale_price).toBe('C');
    expect(result.repeatedHeadings).toEqual([]);
  });

  it('names the columns that are missing, or empty on every line', () => {
    const result = sheet('name,generic,stock\nTEST-Napa,,5\nTEST-Seclo,,6\n');

    expect(result.emptyFields).toEqual([
      'generic', 'manufacturer', 'type', 'batch_no', 'expiry_date',
      'purchase_price', 'sale_price', 'unit', 'threshold', 'barcode',
    ]);
  });
});

describe('readMedicineSheet: what it cannot read', () => {
  it.each([
    ['an Excel workbook', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2]), 'excel_file'],
    ['an old Excel workbook', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]), 'excel_file'],
    ['a UTF-16 file', new Uint8Array([0xff, 0xfe, 0x6e, 0x00]), 'not_a_sheet'],
    ['a file with zero bytes in it', new Uint8Array([0x6e, 0x00, 0x61, 0x00]), 'not_a_sheet'],
    ['an empty file', new Uint8Array(), 'empty'],
    ['only blank lines', bytes('\r\n , \r\n'), 'empty'],
    ['headings and nothing under them', bytes('name,stock\n'), 'empty'],
    ['only the example line', bytes(EXAMPLE_COLUMNS + '\n' + EXAMPLE + '\n'), 'empty'],
    ['a line of more cells than any list of medicines has', bytes('name,stock\n' + 'x,'.repeat(201) + '\n'), 'not_a_sheet'],
    ['no heading for the medicine', bytes('stock,price\n5,10\n'), 'no_headings'],
    ['headings further to the right than any sheet has', bytes(`${','.repeat(200)}name,stock\n${','.repeat(200)}TEST-Napa,5\n`), 'no_headings'],
    ['a quote that never closes', bytes('name,stock\n"TEST-Napa,5\n'), 'broken_quotes'],
  ])('refuses %s', (_what, input, reason) => {
    expect(refusal(input)).toBe(reason);
  });

  it('refuses more lines than one sheet may hold, and accepts exactly that many', () => {
    const lines = (count: number): Uint8Array => bytes('name\n' + 'TEST\n'.repeat(count));

    expect(refusal(lines(MAX_SHEET_LINES))).toBe('accepted');
    expect(refusal(lines(MAX_SHEET_LINES + 1))).toBe('too_many_lines');
  });

  it('refuses a file over 2 MiB', () => {
    expect(refusal(bytes('name\n' + 'x'.repeat(2 * 1024 * 1024)))).toBe('too_large');
  });
});

// The file is read in one go, so while it is read the whole panel waits. Each
// of these is a small file that held it up for seconds to hours.
describe('readMedicineSheet: a file made to hold the panel up', () => {
  // As many and as long as the reader lets through.
  const fullOf = (cell: string): string => Array.from({ length: 10 }, () => Array(200).fill(cell).join(',')).join('\n');

  it.each([
    ['headings of open brackets', fullOf('('.repeat(1_000))],
    ['headings that are nearly a pharmacy tag', 'name' + (',pharmacy:' + ' '.repeat(990) + 'x').repeat(199) + '\nA\n'],
    ['one endless heading', 'name,' + '('.repeat(200_000) + '\nA,1\n'],
    ['thousands of blank columns over thousands of blank lines', 'name' + ','.repeat(40_000) + '\nA\n' + '\n'.repeat(40_000)],
    ['a million lines', 'name\n' + 'A\n'.repeat(1_000_000)],
    ['two million line ends', 'name\nA\n' + '\n'.repeat(2_000_000)],
    ['a million headings', 'name' + ',a'.repeat(1_000_000) + '\nA\n'],
    ['two million blank cells between two headings', 'name' + ','.repeat(2_000_000) + 'stock\nA\n'],
    ['a million blank cells in the first line below them', 'name\nA' + ','.repeat(1_000_000) + 'x\n'],
  ])('is read or refused at once: %s', (_what, text) => {
    const input = bytes(text);

    expect(processorMillis(() => readMedicineSheet(input))).toBeLessThan(QUICK_MS);
  }, 60_000);
});
