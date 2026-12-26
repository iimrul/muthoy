// The example line of a sheet: it shows how a line looks and is never a
// medicine (founder 2026-12-26).
//
// ONLY WHILE NOBODY TOUCHED IT. People type over the example instead of under
// it. A line that was changed anywhere is somebody's medicine, so it is read,
// and what is still the example's own text on it is pointed at.
//
// Pure: no React, database or Next imports.

import { type SheetField, type TemplateField } from './medicineSheetColumns';

/** The line in the downloaded sheet. Its expiry date is made for the day of the download. */
export const EXAMPLE_LINE: Readonly<Record<Exclude<TemplateField, 'expiry_date'>, string>> = {
  name: 'Example Medicine 500',
  generic: 'Example Generic',
  manufacturer: 'Example Company',
  type: 'tablet',
  batch_no: 'EXAMPLE-1',
  stock: '100',
  purchase_price: '0.80',
  sale_price: '1.20',
  unit: 'piece',
  threshold: '20',
  barcode: '',
};

type Cells = Readonly<Partial<Record<SheetField, string>>>;

/** Ours, and the two in the app's own CSV template (apps/mobile domain/inventoryCsvTemplate.ts). */
const EXAMPLES: readonly Cells[] = [
  EXAMPLE_LINE,
  { name: 'Napa 500mg', generic: 'Paracetamol', batch_no: 'EXAMPLE-1', stock: '100', purchase_price: '0.80', sale_price: '1.20' },
  { name: 'Telmepress 20', generic: 'Telmisartan', batch_no: 'EXAMPLE-2', stock: '50', purchase_price: '6.00', sale_price: '8.00' },
];
const COMPARED = ['generic', 'stock', 'purchase_price', 'sale_price'] as const satisfies readonly SheetField[];

/** A spreadsheet saves 0.80 as 0.8. */
const isSame = (written: string, example: string | undefined): boolean =>
  written === example || (written !== '' && Number(written) === Number(example));

/** The line is an example exactly as it was downloaded; a column that was taken out of the sheet does not count. */
export function isUntouchedExample(cells: Cells): boolean {
  return EXAMPLES.some((example) =>
    cells.name === example.name && cells.batch_no === example.batch_no
    && COMPARED.every((field) => cells[field] === undefined || isSame(cells[field], example[field])));
}

const EXAMPLE_TEXTS: ReadonlySet<string> = new Set([EXAMPLE_LINE.name, EXAMPLE_LINE.generic, EXAMPLE_LINE.manufacturer]);
const EXAMPLE_BATCH = /^example-\d{1,3}$/i;

/** The cell still says what the example says, so it says nothing about a medicine. */
export const isExampleText = (text: string): boolean => EXAMPLE_TEXTS.has(text) || EXAMPLE_BATCH.test(text);
