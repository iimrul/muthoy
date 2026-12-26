import { describe, expect, it } from 'vitest';
import { QUICK_MS, processorMillis } from '../test/processorTime';
import { checkMedicineSheet, LINES_PER_PART } from './medicineSheetCheck';
import { planMedicineSheet, type ShopMedicine } from './medicineSheetPlan';
import { readMedicineSheet } from './medicineSheetRead';

const HEADINGS = 'name,generic,manufacturer,type,batch_no,expiry_date,stock,purchase_price,sale_price,unit,threshold,barcode';

const shopMedicine = (over: Partial<ShopMedicine> = {}): ShopMedicine => ({
  id: 'shop-napa', name: 'TEST-Napa', generic: 'Paracetamol', manufacturer: 'TEST Pharma', type: 'tablet', ...over,
});

/** name, generic, company, form, batch, expiry, stock, cost, price, unit, level, barcode */
function checkedLines(lines: readonly string[]) {
  const sheet = readMedicineSheet(new TextEncoder().encode([HEADINGS, ...lines].join('\n')));
  if (!sheet.ok) throw new Error(sheet.reason);
  return checkMedicineSheet(sheet, '2026-12-26').lines;
}
const plan = (lines: readonly string[], shop: readonly ShopMedicine[] = []) => planMedicineSheet(checkedLines(lines), shop);
const batches = (result: ReturnType<typeof plan>) => result.parts.flatMap((part) => part.batches);
const medicines = (result: ReturnType<typeof plan>) => result.parts.flatMap((part) => part.medicines);

describe('planMedicineSheet: what goes to the database', () => {
  it('defines a new medicine once and hangs its batches on it', () => {
    const result = plan([
      'TEST-Napa,Paracetamol,TEST Pharma,tablet,B1,2027-12-31,100,0.80,1.20,piece,20,111',
      'TEST-Napa,Paracetamol,TEST Pharma,tablet,B2,,50,0.90,1.30,piece,,',
    ]);

    expect(result).toEqual({
      findings: [],
      parts: [{
        part: 1,
        lineCount: 2,
        medicines: [{
          n: 1, name: 'TEST-Napa', generic: 'Paracetamol', manufacturer: 'TEST Pharma', type: 'tablet',
          unit: 'piece', threshold: 20, barcode: '111',
        }],
        batches: [
          { line: 2, medicine: 1, batch_no: 'B1', expiry_date: '2027-12-31', stock: 100, purchase_price: 80, sale_price: 120 },
          { line: 3, medicine: 1, batch_no: 'B2', expiry_date: null, stock: 50, purchase_price: 90, sale_price: 130 },
        ],
      }],
    });
  });

  it('takes the alert level and the barcode from the first line that gives one', () => {
    const [medicine] = medicines(plan([
      'TEST-Napa,Paracetamol,TEST Pharma,,B1,,1,1,2,,,',
      'TEST-Napa,Paracetamol,TEST Pharma,,B2,,1,1,2,,30,111',
      'TEST-Napa,Paracetamol,TEST Pharma,,B3,,1,1,2,,40,222',
    ]));

    expect(medicine).toMatchObject({ threshold: 30, barcode: '111' });
  });

  it('leaves a barcode out of the second medicine that claims it: the scanner would find the wrong one', () => {
    const result = plan([
      'TEST-Napa,Paracetamol,TEST Pharma,,B1,,1,1,2,,,111',
      'TEST-Seclo,Omeprazole,TEST Pharma,,B1,,1,1,2,,,111',
    ]);

    expect(medicines(result).map((medicine) => medicine.barcode)).toEqual(['111', null]);
    expect(result.findings).toEqual([
      { line: 3, column: 'barcode', code: 'barcode_repeated', written: '111', stored: null, about: '2' },
    ]);
  });
});

describe('planMedicineSheet: a medicine the pharmacy already has', () => {
  const line = (company: string, form = 'tablet', name = 'TEST-Napa') =>
    `${name},Paracetamol,${company},${form},B1,,5,1,2,,,`;

  it('is joined, however the sheet spells the name and the company', () => {
    const result = plan([line('TEST Pharmaceuticals Ltd.', 'Tab', 'test-napa')], [shopMedicine()]);

    expect(medicines(result)).toEqual([]);
    expect(batches(result)).toEqual([expect.objectContaining({ medicine_id: 'shop-napa' })]);
    expect(batches(result)[0]).not.toHaveProperty('medicine');
    expect(result.findings).toEqual([]);
  });

  it('is the oldest one when the pharmacy has it twice', () => {
    const result = plan([line('TEST Pharma')], [shopMedicine({ id: 'older' }), shopMedicine({ id: 'newer' })]);

    expect(batches(result)[0]).toMatchObject({ medicine_id: 'older' });
  });

  it('is never another form of it', () => {
    const result = plan([line('TEST Pharma', 'capsule')], [shopMedicine()]);

    expect(medicines(result)).toEqual([expect.objectContaining({ n: 1, type: 'capsule' })]);
  });

  it.each([null, 'Allopathic'])('takes a stated form when the pharmacy recorded none (%s)', (type) => {
    expect(batches(plan([line('TEST Pharma')], [shopMedicine({ type })]))[0]).toMatchObject({ medicine_id: 'shop-napa' });
  });

  it('is not joined by two forms at once when the pharmacy recorded none', () => {
    const result = plan([line('TEST Pharma', 'tablet'), line('TEST Pharma', 'capsule')], [shopMedicine({ type: null })]);

    expect(medicines(result).map((medicine) => medicine.type)).toEqual(['tablet', 'capsule']);
  });

  it('is joined by a line with no form when there is only one', () => {
    expect(batches(plan([line('TEST Pharma', '')], [shopMedicine()]))[0]).toMatchObject({ medicine_id: 'shop-napa' });
  });
});

describe('planMedicineSheet: a form the sheet leaves blank', () => {
  const line = (form: string, batch: string) => `TEST-Napa,Paracetamol,TEST Pharma,${form},${batch},,5,1,2,,,`;

  it('is the one form the sheet gives that medicine elsewhere', () => {
    const result = plan([line('', 'B1'), line('tablet', 'B2')]);

    expect(medicines(result)).toEqual([expect.objectContaining({ type: 'tablet' })]);
    expect(result.findings).toEqual([]);
  });

  it('is pointed at when the sheet gives that medicine two forms', () => {
    const result = plan([line('tablet', 'B1'), line('capsule', 'B2'), line('', 'B3')]);

    expect(medicines(result).map((medicine) => medicine.type)).toEqual(['tablet', 'capsule', null]);
    expect(result.findings).toEqual([
      { line: 4, column: 'type', code: 'form_unclear', written: '', stored: null, about: null },
    ]);
  });

  it('is pointed at with what the line says, when that is no form the app knows', () => {
    const result = plan([line('tablet', 'B1'), line('capsule', 'B2'), line('pill', 'B3')]);

    expect(result.findings).toMatchObject([{ line: 4, code: 'form_unclear', written: 'pill' }]);
  });

  it('is pointed at when the pharmacy has two forms, and joins neither', () => {
    const shop = [shopMedicine(), shopMedicine({ id: 'capsule', type: 'capsule' })];
    const result = plan([line('', 'B1')], shop);

    expect(medicines(result)).toEqual([expect.objectContaining({ type: null })]);
    expect(result.findings.map((finding) => finding.code)).toEqual(['form_unclear']);
  });

  it('joins the one without a form when the pharmacy has that too', () => {
    const shop = [shopMedicine(), shopMedicine({ id: 'formless', type: null })];
    const result = plan([line('', 'B1')], shop);

    expect(batches(result)[0]).toMatchObject({ medicine_id: 'formless' });
    expect(result.findings.map((finding) => finding.code)).toEqual(['form_unclear']);
  });

  it('is no question when the pharmacy only has the same form twice', () => {
    const result = plan([line('', 'B1')], [shopMedicine({ id: 'older' }), shopMedicine({ id: 'newer' })]);

    expect(batches(result)[0]).toMatchObject({ medicine_id: 'older' });
    expect(result.findings).toEqual([]);
  });
});

describe('planMedicineSheet: a company spelled almost like another', () => {
  const line = (company: string, extra = 'tablet,B1') => `TEST-Napa,Paracetamol,${company},${extra},,5,1,2,,,`;

  it('is one medicine when only the legal words differ, with the first spelling', () => {
    expect(medicines(plan([line('TEST Pharma'), line('TEST Pharmaceuticals Ltd', 'tablet,B2')]))).toEqual([
      expect.objectContaining({ manufacturer: 'TEST Pharma' }),
    ]);
  });

  it('is pointed at, and kept apart, when the pharmacy has the other spelling', () => {
    const result = plan([line('Beximko'), line('Beximko', 'tablet,B2')], [shopMedicine({ manufacturer: 'Beximco' })]);

    expect(medicines(result)).toHaveLength(1);
    expect(result.findings).toEqual([
      { line: 2, column: 'manufacturer', code: 'company_similar', written: 'Beximko', stored: 'Beximko', about: 'Beximco' },
    ]);
  });

  it('is pointed at when the other spelling is higher up in the sheet', () => {
    expect(plan([line('Beximco'), line('Beximko')]).findings).toEqual([
      expect.objectContaining({ line: 3, code: 'company_similar', about: 'Beximco' }),
    ]);
  });

  it('is not compared across different medicines or different forms', () => {
    expect(plan([line('Beximco'), 'TEST-Seclo,Omeprazole,Beximko,tablet,B1,,5,1,2,,,']).findings).toEqual([]);
    expect(plan([line('Beximco'), line('Beximko', 'capsule,B1')]).findings).toEqual([]);
  });
});

describe('planMedicineSheet: the same medicine and batch on two lines', () => {
  const line = (batch: string, stock: string, price = '2', expiry = '2027-12-31') =>
    `TEST-Napa,Paracetamol,TEST Pharma,,${batch},${expiry},${stock},1,${price},,,`;

  it('is counted together when the price and the date agree', () => {
    const result = plan([line('b1', '100'), line('B2', '7'), line('B1', '50')]);

    expect(batches(result).map((batch) => [batch.line, batch.batch_no, batch.stock])).toEqual([[2, 'b1', 150], [3, 'B2', 7]]);
    expect(result.findings).toEqual([
      { line: 4, column: 'stock', code: 'line_repeated', written: '50', stored: '150', about: '2' },
    ]);
  });

  it('gets its own batch number when the price or the date differs, and later twins join it', () => {
    const result = plan([line('B1', '100'), line('B1', '50', '3'), line('B1', '5', '3'), line('B1', '1', '2', '2028-01-31')]);

    expect(batches(result).map((batch) => [batch.batch_no, batch.stock])).toEqual([['B1', 100], ['B1-2', 55], ['B1-3', 1]]);
    expect(result.findings.map((finding) => [finding.line, finding.code, finding.written, finding.stored, finding.about])).toEqual([
      [3, 'line_batch_differs', 'B1', 'B1-2', '2'],
      [4, 'line_repeated', '5', '55', '3'],
      [5, 'line_batch_differs', 'B1', 'B1-3', '2'],
    ]);
  });

  it('never makes a number the sheet uses for something else', () => {
    const result = plan([line('B1', '1'), line('B1', '2', '3'), line('b1-2', '3', '4')]);

    expect(batches(result).map((batch) => batch.batch_no)).toEqual(['B1', 'B1-3', 'b1-2']);
  });

  it('names lines without a batch number NO-BATCH, NO-BATCH-2', () => {
    const result = plan([line('', '1'), line('B1', '1'), line('', '2', '3'), line('', '4')]);

    expect(batches(result).map((batch) => [batch.batch_no, batch.stock])).toEqual([['NO-BATCH', 5], ['B1', 1], ['NO-BATCH-2', 2]]);
  });

  it('stays within the largest count one batch may hold', () => {
    expect(batches(plan([line('B1', '1000000'), line('B1', '1')])).map((batch) => [batch.batch_no, batch.stock])).toEqual([
      ['B1', 1_000_000], ['B1-2', 1],
    ]);
  });

  it('gives two long numbers that begin alike a number each, when both clash', () => {
    const [one, two] = ['B'.repeat(195) + '1', 'B'.repeat(195) + '2'];
    const numbers = batches(plan([
      line(one!, '1'), line(two!, '2'), line(one!, '3', '3'), line(two!, '4', '3'), line(one!, '5', '4'),
    ])).map((batch) => batch.batch_no);

    expect(numbers.slice(2)).toEqual(['B'.repeat(192) + '-2', 'B'.repeat(192) + '-3', 'B'.repeat(192) + '-4']);
  });

  it('keeps a long batch number inside the 200 characters the database takes', () => {
    const long = 'B'.repeat(200);
    const numbers = batches(plan([line(long, '1'), line(long, '2', '3')])).map((batch) => batch.batch_no);

    expect(numbers.map((number) => number.length <= 200)).toEqual([true, true]);
    expect(new Set(numbers).size).toBe(2);
  });

  it('does not mix the same batch number of two medicines', () => {
    expect(batches(plan([line('B1', '1'), 'TEST-Seclo,Omeprazole,TEST Pharma,,B1,2027-12-31,2,1,2,,,']))).toHaveLength(2);
  });
});

describe('planMedicineSheet: parts', () => {
  const name = (index: number) => `TEST-${index},Generic,TEST Pharma,,B1,,1,1,2,,,`;
  const many = Array.from({ length: LINES_PER_PART }, (_, index) => name(index));

  it('repeats the definition of a medicine in every part that needs it, word for word', () => {
    const [first, second] = plan([...many, 'test-0,Generic,TEST Pharma,,B2,,1,1,2,,,']).parts;

    expect(second).toMatchObject({ part: 2, lineCount: 1, batches: [{ medicine: 1, batch_no: 'B2' }] });
    expect(second?.medicines).toEqual([first?.medicines[0]]);
  });

  it('has no part for lines that were all counted into an earlier one', () => {
    expect(plan([...many, name(0)]).parts.map((part) => [part.part, part.batches.length])).toEqual([[1, LINES_PER_PART]]);
  });

  it('plans the same second part once the first has been added', () => {
    const lines = [...many, 'TEST-0,Generic,TEST Pharma,,B1,,1,1,9,,,'];
    const before = plan(lines).parts[1];
    const shop = many.map((_, index) => shopMedicine({
      id: 'made-' + index, name: 'TEST-' + index, generic: 'Generic', type: null,
    }));
    const after = plan(lines, shop).parts[1];

    expect(before?.batches[0]).toMatchObject({ batch_no: 'B1-2' });
    expect(after?.batches[0]).toMatchObject({ batch_no: 'B1-2', medicine_id: 'made-0' });
  });

  it.each([
    ['one batch at 5,000 prices', (index: number) => `TEST-Napa,Paracetamol,TEST Pharma,,B1,,1,1,${index + 2},,,`],
    ['one name from 5,000 companies', (index: number) => `TEST-Napa,Paracetamol,Company ${index * 7919},,B1,,1,1,2,,,`],
  ])('is not held up by a column in the wrong place: %s', (_what, line) => {
    const lines = Array.from({ length: 5_000 }, (_, index) => line(index));

    expect(batches(plan(lines))).toHaveLength(5_000);
  }, 10_000);

  it('plans a full sheet against a full pharmacy', () => {
    const lines = Array.from({ length: 5_000 }, (_, index) => name(index));
    const shop = lines.map((_, index) => shopMedicine({ id: 'id-' + index, name: 'TEST-' + index, generic: 'Generic' }));

    expect(plan(lines, shop).parts.map((part) => part.batches.length)).toEqual(Array.from({ length: 10 }, () => 500));
  });
});

describe('planMedicineSheet: a sheet made to hold the panel up', () => {
  it.each([190, 28])('is planned at once when one medicine has thousands of companies of %i letters', (length) => {
    const lines = checkedLines(
      Array.from({ length: 5_000 }, (_, index) => `TEST-A,g,${'x'.repeat(length)}${index},,B1,,1,1,2,,,`),
    );

    expect(processorMillis(() => planMedicineSheet(lines, []))).toBeLessThan(QUICK_MS);
  }, 60_000);

  it('is planned at once when thousands of lines clash and their next numbers are taken', () => {
    const batch = 'b'.repeat(190);
    const line = (batchNo: string, price: number) => `TEST-A,g,TEST Pharma,,${batchNo},,1,1,${price},,,`;
    const lines = checkedLines([
      ...Array.from({ length: 2_499 }, (_, index) => line(batch + '-' + (index + 2), 2)),
      ...Array.from({ length: 2_500 }, (_, index) => line(batch, index + 3)),
    ]);
    let numbers: string[] = [];

    expect(processorMillis(() => {
      numbers = planMedicineSheet(lines, []).parts.flatMap((part) => part.batches.map((made) => made.batch_no));
    })).toBeLessThan(QUICK_MS);
    expect(new Set(numbers).size).toBe(4_999);
    expect(numbers.slice(2_499, 2_501)).toEqual([batch, batch + '-2501']);
  }, 200_000);

  it('still compares the companies of an ordinary sheet of the largest size', () => {
    const lines = Array.from({ length: 5_000 }, (_, index) =>
      `TEST-${index % 2_500},g,${index < 2_500 ? 'Beximco' : 'Beximko'},,B1,,1,1,2,,,`);

    expect(plan(lines).findings).toHaveLength(2_500);
  }, 60_000);
});
