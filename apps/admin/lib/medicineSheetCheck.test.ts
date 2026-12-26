import { describe, expect, it } from 'vitest';
import { QUICK_MS, processorMillis } from '../test/processorTime';
import { checkMedicineSheet, LINES_PER_PART, type SheetFinding } from './medicineSheetCheck';
import { readMedicineSheet } from './medicineSheetRead';

const TODAY = '2026-12-26';
const HEADINGS = 'name,generic,manufacturer,type,batch_no,expiry_date,stock,purchase_price,sale_price,unit,threshold,barcode';
const GOOD = 'TEST-Napa 500,Paracetamol,TEST Pharma,tablet,B1,2027-12-31,100,0.80,1.20,piece,20,8941234567896';

function check(...lines: string[]) {
  const sheet = readMedicineSheet(new TextEncoder().encode(lines.join('\n')));
  if (!sheet.ok) throw new Error(sheet.reason);
  return checkMedicineSheet(sheet, TODAY);
}
/** One line under the full headings, after a good line, so no column is empty throughout. */
const findingsFor = (line: string): SheetFinding[] => check(HEADINGS, GOOD, line).findings;

describe('checkMedicineSheet: a clean line', () => {
  it('comes out as what will be stored, with nothing to point at', () => {
    expect(check(HEADINGS, GOOD)).toEqual({
      findings: [],
      eitherWayDates: null,
      lines: [{
        line: 2, part: 1, name: 'TEST-Napa 500', generic: 'Paracetamol', manufacturer: 'TEST Pharma',
        form: 'tablet', writtenForm: 'tablet', batchNo: 'B1', expiryDate: '2027-12-31', stock: 100, purchasePrice: 80, salePrice: 120,
        unit: 'piece', threshold: 20, barcode: '8941234567896',
      }],
    });
  });

  it('asks for nothing that the founder made optional', () => {
    expect(findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,B2,,20,4,6,,,')).toEqual([]);
  });
});

describe('checkMedicineSheet: which line, which column, what is wrong', () => {
  it('names each mistake on its own, in the order of the columns', () => {
    expect(findingsFor('TEST-Seclo,,,pill,B2,soon,,abc,-6,box,low,8.94E+12')).toEqual([
      { line: 3, column: 'generic', code: 'generic_missing', written: '', stored: null, about: null },
      { line: 3, column: 'manufacturer', code: 'company_missing', written: '', stored: null, about: null },
      { line: 3, column: 'type', code: 'form_unknown', written: 'pill', stored: null, about: null },
      { line: 3, column: 'expiry_date', code: 'expiry_unreadable', written: 'soon', stored: null, about: null },
      { line: 3, column: 'stock', code: 'stock_missing', written: '', stored: '0', about: null },
      { line: 3, column: 'purchase_price', code: 'price_unreadable', written: 'abc', stored: '৳0.00', about: null, isMoney: true },
      { line: 3, column: 'sale_price', code: 'price_negative', written: '-6', stored: '৳0.00', about: null, isMoney: true },
      { line: 3, column: 'unit', code: 'unit_pack', written: 'box', stored: 'box', about: null },
      { line: 3, column: 'threshold', code: 'threshold_unreadable', written: 'low', stored: null, about: null },
      { line: 3, column: 'barcode', code: 'barcode_lost', written: '8.94E+12', stored: null, about: null },
    ]);
  });

  it.each([
    ['“the same as above”', 'ditto_mark', ['""""', 'ঐ', 'do', '""""', '""""', '""""', 'ঐ', 'ঐ', '""""', 'do', 'do']],
    ['an error of the spreadsheet', 'cell_error',
      ['#N/A', '#REF!', '#NAME?', '#VALUE!', '########', '#DIV/0!', '#REF!', '#REF!', '#REF!', '#REF!', '#REF!']],
  ])('points at %s in every column, and stores none of it', (_what, code, cells) => {
    const findings = findingsFor(['TEST-Seclo', ...cells].join(','));

    expect(findings.map((finding) => [finding.column, finding.code, finding.stored])).toEqual([
      ['generic', code, null],
      ['manufacturer', code, null],
      ['type', code, null],
      ['batch_no', code, 'NO-BATCH'],
      ['expiry_date', code, null],
      ['stock', code, '0'],
      ['purchase_price', code, '৳0.00'],
      ['sale_price', code, '৳0.00'],
      ['unit', code, 'piece'],
      ['threshold', code, null],
      ['barcode', code, null],
    ]);
    expect(findings.map((finding) => finding.written)).toEqual(cells.map((cell) => (cell === '""""' ? '"' : cell)));
  });

  it('points at a batch number the spreadsheet shortened, and does not store what is left of it', () => {
    expect(findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,1.23457E+11,,20,4,6,,,')).toEqual([
      { line: 3, column: 'batch_no', code: 'batch_lost', written: '1.23457E+11', stored: 'NO-BATCH', about: null },
    ]);
  });

  it('says what will be stored for a date it had to work out', () => {
    expect(findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,B2,27-Dec,20,4,6,,,')).toEqual([
      { line: 3, column: 'expiry_date', code: 'expiry_guessed', written: '27-Dec', stored: '2027-12-31', about: null },
    ]);
  });

  it('points at a sale price of zero as well as a blank one: it could be sold for nothing', () => {
    expect(findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,B2,,20,4,0,,,')).toEqual([
      { line: 3, column: 'sale_price', code: 'price_missing', written: '0', stored: '৳0.00', about: null, isMoney: true },
    ]);
  });

  it('lets a cost of zero pass: free stock is ordinary', () => {
    expect(findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,B2,,20,0,6,,,')).toEqual([]);
  });

  it('points at a cost above the sale price, and at no other pair', () => {
    expect(findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,B2,,20,60,6,,,')).toEqual([
      { line: 3, column: 'purchase_price', code: 'price_loss', written: '60', stored: '৳60.00', about: null, isMoney: true },
    ]);
    expect(findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,B2,,20,6,6,,,')).toEqual([]);
  });

  it('points at a comma that split a line, by the cell that has no heading', () => {
    expect(findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,B2,,20,4,6,,,,extra')).toEqual([
      { line: 3, column: null, letter: 'M', code: 'cells_shifted', written: 'extra', stored: null, about: null },
    ]);
  });

  it('shows a long cell cut short, never the whole of it', () => {
    const [finding] = findingsFor('TEST-Seclo,Omeprazole,TEST Pharma,,B2,' + 'x'.repeat(500) + ',20,4,6,,,');

    expect(finding?.written).toBe('x'.repeat(60) + '…');
  });
});

describe('checkMedicineSheet: the name of the medicine', () => {
  it('uses the generic when the name is blank, and says so', () => {
    const result = check(HEADINGS, GOOD, ',Omeprazole,TEST Pharma,,B2,,20,4,6,,,');

    expect(result.lines[1]).toMatchObject({ name: 'Omeprazole', generic: 'Omeprazole' });
    expect(result.findings).toEqual([
      { line: 3, column: 'name', code: 'name_missing', written: '', stored: 'Omeprazole', about: null },
    ]);
  });

  it('uses the generic when the name only says “the same as above”', () => {
    expect(findingsFor('"""",Omeprazole,TEST Pharma,,B2,,20,4,6,,,')).toEqual([
      { line: 3, column: 'name', code: 'ditto_mark', written: '"', stored: 'Omeprazole', about: null },
    ]);
  });

  it('leaves out a line with no medicine on it', () => {
    const result = check(HEADINGS, GOOD, ',,TEST Pharma,,B2,,20,4,6,,,');

    expect(result.lines).toHaveLength(1);
    expect(result.findings).toEqual([
      { line: 3, column: null, code: 'line_unnamed', written: '', stored: null, about: null },
    ]);
  });

  it.each(['Total', 'Grand Total:', 'মোট', 'সর্বমোট'])('leaves out the line of sums: %s', (word) => {
    const result = check(HEADINGS, GOOD, word + ',,,,,,5000,,,,,');

    expect(result.lines).toHaveLength(1);
    expect(result.findings).toEqual([
      { line: 3, column: null, code: 'line_total', written: word, stored: null, about: null },
    ]);
  });

  it('leaves out a line of sums with a dash in every other cell', () => {
    expect(findingsFor('Total,-,-,-,-,-,5000,-,-,-,-,-').map((finding) => finding.code)).toEqual(['line_total']);
  });

  it('keeps a medicine whose name only begins like a sum', () => {
    expect(check(HEADINGS, GOOD, 'Total,Vitamins,TEST Pharma,,B2,,20,4,6,,,').lines).toHaveLength(2);
    expect(check(HEADINGS, GOOD, 'Total 5,,,,,,20,4,6,,,').lines).toHaveLength(2);
  });

  it('points at what is left of the example when somebody typed over it, and keeps the medicine', () => {
    const result = check(HEADINGS, 'TEST-Napa 500,Example Generic,Example Company,tablet,EXAMPLE-1,2027-12-31,40,0.80,1.20,piece,20,');

    expect(result.lines).toEqual([expect.objectContaining({ name: 'TEST-Napa 500', generic: '', manufacturer: '', batchNo: '', stock: 40 })]);
    expect(result.findings.map(({ line, column, code, written, stored }) => [line, column, code, written, stored])).toEqual([
      [2, 'generic', 'example_text', 'Example Generic', null],
      [2, 'manufacturer', 'example_text', 'Example Company', null],
      [2, 'batch_no', 'example_text', 'EXAMPLE-1', 'NO-BATCH'],
    ]);
  });

  it('leaves out a line that still has the name of the example, and says so', () => {
    const result = check(HEADINGS, GOOD, 'Example Medicine 500,Example Generic,TEST Pharma,tablet,B2,,40,0.80,1.20,piece,20,');

    expect(result.lines).toHaveLength(1);
    expect(result.findings).toEqual([
      { line: 3, column: null, code: 'line_unnamed', written: 'Example Medicine 500', stored: null, about: null },
    ]);
  });

  it('points at letters lost on the way out of Excel, once per cell', () => {
    expect(findingsFor('????,Omeprazole,?? Pharma,,B2,,20,4,6,,,')).toEqual([
      { line: 3, column: 'name', code: 'letters_lost', written: '????', stored: '????', about: null },
      { line: 3, column: 'manufacturer', code: 'letters_lost', written: '?? Pharma', stored: '?? Pharma', about: null },
    ]);
  });
});

// Unread, a column of strengths made Napa 500 and Napa 665 one medicine.
describe('checkMedicineSheet: a column for the strength', () => {
  const names = (...lines: string[]) => check('name,strength,generic,stock', ...lines).lines.map((line) => line.name);

  it('puts it into the name, where the app keeps it', () => {
    expect(names('TEST-Napa,500 mg,g,1', 'TEST-Napa,665mg,g,1', 'TEST-Ace,125 mg/5 ml,g,1', 'TEST-Seclo,,g,1'))
      .toEqual(['TEST-Napa 500 mg', 'TEST-Napa 665mg', 'TEST-Ace 125 mg/5 ml', 'TEST-Seclo']);
  });

  it('does not say it twice', () => {
    expect(names('TEST-Napa 500,500 mg,g,1', 'TEST-নাপা ৫০০,500mg,g,1', 'TEST-Napa Extra,extra,g,1', 'TEST-B 50,500 mg,g,1'))
      .toEqual(['TEST-Napa 500', 'TEST-নাপা ৫০০', 'TEST-Napa Extra', 'TEST-B 50 500 mg']);
  });

  it('puts it after the generic when that has to stand in for the name', () => {
    expect(names(',500 mg,TEST-Paracetamol,1')).toEqual(['TEST-Paracetamol 500 mg']);
  });

  it('keeps the two together within what the database can hold', () => {
    const { lines, findings } = check('name,strength,generic,stock', 'x'.repeat(198) + ',500 mg,g,1');

    expect(lines[0]?.name).toHaveLength(200);
    expect(findings).toContainEqual(expect.objectContaining({ line: 2, column: 'name', code: 'text_cut' }));
  });
});

describe('checkMedicineSheet: a whole column', () => {
  it('says why a column about packs is not read', () => {
    const { findings } = check('name,generic,company,batch,stock,cost,MRP/Strip', 'TEST-Napa,Paracetamol,TEST Pharma,B1,5,1,120');

    expect(findings).toEqual([
      { line: 1, column: 'sale_price', code: 'column_empty', written: '', stored: '৳0.00', about: null, isMoney: true },
      { line: 1, column: null, letter: 'G', code: 'column_pack', written: 'MRP/Strip', stored: null, about: null },
    ]);
  });

  it('says once that a column is missing or empty, not once per line', () => {
    const result = check('name,stock,sale_price', 'TEST-Napa,5,10', 'TEST-Seclo,6,12');

    expect(result.findings).toEqual([
      { line: 1, column: 'generic', code: 'column_empty', written: '', stored: null, about: null },
      { line: 1, column: 'manufacturer', code: 'column_empty', written: '', stored: null, about: null },
      { line: 1, column: 'batch_no', code: 'column_empty', written: '', stored: 'NO-BATCH', about: null },
      { line: 1, column: 'purchase_price', code: 'column_empty', written: '', stored: '৳0.00', about: null, isMoney: true },
    ]);
  });

  it('names a heading it does not know and a second column for the same thing', () => {
    const result = check(
      'name,generic,company,batch,stock,cost,Price,MRP,Rack',
      'TEST-Napa,Paracetamol,TEST Pharma,B1,5,1,2,3,A4',
    );

    expect(result.findings).toEqual([
      { line: 1, column: 'sale_price', letter: 'H', code: 'column_repeated', written: 'MRP', stored: null, about: null },
      { line: 1, column: null, letter: 'I', code: 'column_unknown', written: 'Rack', stored: null, about: null },
    ]);
  });
});

describe('checkMedicineSheet: a sheet made to hold the panel up', () => {
  it.each([
    ['names that are nearly a total', 'name,stock', '.'.repeat(999) + 'x,1'],
    ['prices that are nearly a number', 'name,sale_price', 'A,' + '1'.repeat(997) + 'x'],
    ['names with a long row of marks in them', 'name,stock', 'x' + '!'.repeat(998) + 'x,1'],
  ])('is checked at once: %s', (_what, headings, line) => {
    const lines = Array.from({ length: 2_000 }, () => line);

    expect(processorMillis(() => check(headings, ...lines))).toBeLessThan(QUICK_MS);
  }, 60_000);
});

describe('checkMedicineSheet: dates and parts', () => {
  it('says which way round it read a date that fits both', () => {
    const line = (batch: string, date: string) => `TEST-Napa,Paracetamol,TEST Pharma,,${batch},${date},5,1,2,,,`;

    expect(check(HEADINGS, line('B1', '05/06/2027')).eitherWayDates).toBe('day_first');
    expect(check(HEADINGS, line('B1', '05/06/2027'), line('B2', '12/31/2027')).eitherWayDates).toBe('month_first');
    expect(check(HEADINGS, line('B1', '31/12/2027')).eitherWayDates).toBeNull();
  });

  it('numbers the parts by the lines of the sheet, left-out lines included', () => {
    const lines = Array.from({ length: LINES_PER_PART + 1 }, (_, index) => (index === 0 ? ',,Only a company,1' : `TEST-${index},g,c,1`));
    const result = check('name,generic,company,stock', ...lines);

    expect(result.lines).toHaveLength(LINES_PER_PART);
    expect(result.lines.at(-2)).toMatchObject({ line: LINES_PER_PART + 1, part: 1 });
    expect(result.lines.at(-1)).toMatchObject({ line: LINES_PER_PART + 2, part: 2 });
  });
});
