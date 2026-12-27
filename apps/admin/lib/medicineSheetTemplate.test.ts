import { describe, expect, it } from 'vitest';
import { dateOrderOf } from './medicineSheetDates';
import { SHEET_FIELDS } from './medicineSheetColumns';
import { readMedicineSheet } from './medicineSheetRead';
import { medicineSheetTemplate } from './medicineSheetTemplate';

const SHOP = { id: '7f3a19c2-1111-4222-8333-444455556666', name: 'TEST Rahman Pharmacy' };
const TODAY = '2026-12-26';
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const template = (shop = SHOP) => medicineSheetTemplate(shop, TODAY);

/** The downloaded sheet with one line typed under the example, and its dates as a spreadsheet rewrites them. */
function filled(line: string, exampleDate = '2027-12-31') {
  const sheet = readMedicineSheet(bytes(template().csv.replace('2027-12-31', exampleDate) + line + '\r\n'));
  if (!sheet.ok) throw new Error(sheet.reason);
  return sheet;
}

describe('medicineSheetTemplate', () => {
  it('is an empty sheet to the panel: the example line never counts as a medicine', () => {
    expect(readMedicineSheet(bytes(template().csv))).toEqual({ ok: false, reason: 'empty' });
  });

  it('has every column the panel reads, in one order, and the pharmacy it is for', () => {
    const line = 'TEST-Napa,Paracetamol,TEST Pharma,tablet,B1,2028-01-31,100,0.80,1.20,piece,20,8941234567896,';
    const sheet = filled(line);

    expect(sheet.lines).toEqual([{
      line: 3,
      extraCell: null,
      cells: Object.fromEntries(SHEET_FIELDS.map((field, index) => [field, line.split(',')[index]])),
    }]);
    expect(sheet.madeFor).toEqual({ name: 'TEST Rahman Pharmacy', shopPrefix: '7f3a19c2' });
    expect(sheet.unknownHeadings).toEqual([]);
  });

  // Excel turns the example's date into its own and saves it the way that
  // computer writes dates. The 31st can only be a day, so it settles 05/06.
  it.each([['31/12/2027', 'day_first'], ['12/31/2027', 'month_first']] as const)(
    'shows how the computer that filled it writes dates: %s', (exampleDate, order) => {
      const { dateSamples } = filled('TEST-Napa,g,c,tablet,B1,05/06/2027,100,0.80,1.20,,,,', exampleDate);

      expect(dateOrderOf(dateSamples)).toEqual({ order, hasEitherWay: true });
    },
  );

  it('has an example date that is always ahead', () => {
    expect(medicineSheetTemplate(SHOP, '2027-12-31').csv).toContain('2028-12-31');
  });

  it('explains each column in Bangla beside its name', () => {
    const [headings] = template().csv.split('\r\n');

    expect(headings).toContain('name (ওষুধের নাম)');
    expect(headings).toContain('sale_price (প্রতি পিস বিক্রি দাম)');
  });

  it('is named after the pharmacy, in letters every computer can store', () => {
    expect(template().filename).toBe('medicines-test-rahman-pharmacy-7f3a19c2.csv');
    expect(template({ ...SHOP, name: 'রহমান ফার্মেসি' }).filename).toBe('medicines-7f3a19c2.csv');
    expect(template({ ...SHOP, name: '../..//evil"name' }).filename).toBe('medicines-evil-name-7f3a19c2.csv');
  });

  it('cannot be turned into a formula by a pharmacy name', () => {
    const [headings] = template({ ...SHOP, name: '=HYPERLINK("http://x")' }).csv.split('\r\n');

    expect(headings).toContain('"pharmacy: =HYPERLINK(""http://x"") #7f3a19c2"');
  });
});
