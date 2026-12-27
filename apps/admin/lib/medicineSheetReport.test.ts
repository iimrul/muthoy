import { describe, expect, it } from 'vitest';
import { checkMedicineSheet, type SheetFinding } from './medicineSheetCheck';
import { planMedicineSheet } from './medicineSheetPlan';
import { readMedicineSheet } from './medicineSheetRead';
import { sheetReport } from './medicineSheetReport';
import { LINE_NUMBERS_SHOWN, type SheetReport } from './medicineUploadTypes';

const HEADINGS = 'SL,name,generic,company,type,batch,stock,purchase price,sale price';

function report(lines: readonly string[], limit?: number): SheetReport {
  const sheet = readMedicineSheet(new TextEncoder().encode([HEADINGS, ...lines].join('\n')));
  if (!sheet.ok) throw new Error(sheet.reason);
  const checked = checkMedicineSheet(sheet, '2026-12-26');
  return sheetReport(sheet, checked, planMedicineSheet(checked.lines, []).findings, limit);
}
const places = (findings: readonly SheetFinding[]) => findings.map((finding) => [finding.letter, finding.line, finding.code]);

describe('sheetReport', () => {
  it('names each mistake by letter and line, in the order of the sheet, whoever found it', () => {
    const { findings } = report([
      '1,TEST-Napa,Paracetamol,TEST Co,tablet,B1,5,1,2',
      '2,TEST-Napa,Paracetamol,TEST Co,tablet,B1,6,1,2',
      '3,TEST-Seclo,Omeprazole,TEST Co,capsule,B1,many,4,6',
      '4,,,,,,7,,',
    ]);

    // Line 3 is compared with line 2 by the plan; the rest is read cell by cell.
    expect(places(findings)).toEqual([
      ['G', 3, 'line_repeated'], ['G', 4, 'stock_unreadable'], [undefined, 5, 'line_unnamed'],
    ]);
  });

  it('has no letter for a column the sheet does not have', () => {
    const sheet = readMedicineSheet(new TextEncoder().encode('name,stock,sale price\nTEST-Napa,5,2\n'));
    if (!sheet.ok) throw new Error(sheet.reason);

    const { findings } = sheetReport(sheet, checkMedicineSheet(sheet, '2026-12-26'), []);

    expect(findings.map((finding) => [finding.column, finding.letter])).toEqual([
      ['generic', undefined], ['manufacturer', undefined], ['batch_no', undefined], ['purchase_price', undefined],
    ]);
  });

  it('sends the first mistakes when there are too many, and says how many there are', () => {
    const lines = Array.from({ length: 5 }, (_, index) => `${index},TEST-${index},g,c,tablet,B1,many,1,2`);

    const { findings, findingCount } = report(lines, 3);

    expect(places(findings)).toEqual([['G', 2, 'stock_unreadable'], ['G', 3, 'stock_unreadable'], ['G', 4, 'stock_unreadable']]);
    expect(findingCount).toBe(5);
  });

  it('counts every kind of mistake by column, the commonest first, also the ones not sent', () => {
    const { problems } = report([
      '1,TEST-A,g,c,tablet,B1,5,free,2',
      '2,TEST-B,g,c,tablet,B1,many,1,2',
      '3,TEST-C,g,c,tablet,B1,many,1,free',
    ], 1);

    expect(problems).toEqual([
      { code: 'stock_unreadable', column: 'stock', count: 2 },
      { code: 'price_unreadable', column: 'purchase_price', count: 1 },
      { code: 'price_unreadable', column: 'sale_price', count: 1 },
    ]);
  });

  it('counts the lines that go in without a sale price, and names the first of them', () => {
    const lines = Array.from({ length: LINE_NUMBERS_SHOWN + 2 }, (_, index) => `${index},TEST-${index},g,c,tablet,B1,5,1,0`);

    const { noSalePrice, lineCount } = report([...lines, 'x,TEST-Last,g,c,tablet,B1,5,1,2']);

    expect(lineCount).toBe(LINE_NUMBERS_SHOWN + 3);
    expect(noSalePrice.count).toBe(LINE_NUMBERS_SHOWN + 2);
    expect(noSalePrice.lines).toEqual(Array.from({ length: LINE_NUMBERS_SHOWN }, (_, index) => index + 2));
  });
});
