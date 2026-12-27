// The words of the medicine upload, in the reader's language (founder
// 2026-12-26). The person reading is not technical: every mistake is one short
// sentence that says what is wrong and, where it helps, what to write instead.
//
// THE BROWSER GETS WORDS, NOT THE DICTIONARY. This runs on the server and
// returns plain strings for the client tool (components/pharmacies/
// MedicineUploadTool.tsx). A {placeholder} that is only known once the answer
// arrives is left in the sentence; lib/medicineUploadView.ts fills it in.
//
// Pure: no React, database or Next imports.

import { formatNumber } from '@muthoy/utils';
import { type Translate } from '../i18n/translate';
import { MAX_TEXT_LENGTH } from './medicineSheetCells';
import { MAX_SHEET_BYTES, MAX_SHEET_LINES } from './medicineSheetRead';
import { type MedicineUploadWords } from './medicineUploadView';

const refusalWords = (t: Translate): MedicineUploadWords['refusals'] => {
  const refused = t('This request was refused. Load the page again and try again.');
  return {
    shop_unavailable: t('This pharmacy is closed, so nothing can be added to it.'),
    read_only: t('Because of its plan this pharmacy can only look at its data now. Nothing can be added until the plan is active again.'),
    no_owner: t('This pharmacy has no owner account yet, so nothing can be added to it.'),
    empty: t('There is no medicine in this file.'),
    excel_file: t('This is an Excel file. Save it as CSV first. In Excel: File, Save As, “CSV UTF-8”.'),
    not_a_sheet: t('This file is not a CSV sheet. In Excel: File, Save As, “CSV UTF-8”.'),
    mistakes_list: t('This is the list of mistakes, not the sheet. Upload the corrected sheet.'),
    too_large: t('This file is larger than {size} MB. Split it into two sheets.', { size: MAX_SHEET_BYTES / 1024 / 1024 }),
    too_many_lines: t('This sheet has more than {lines} lines. Split it into two sheets.', { lines: formatNumber(MAX_SHEET_LINES) }),
    broken_quotes: t('A quotation mark (") in this file is never closed, so the file cannot be read. Save it as CSV again from Excel or Google Sheets.'),
    no_headings: t('The column names were not found. The sheet needs a line with names such as name, stock and sale_price. The downloaded sheet has it.'),
    nothing_to_add: t('No line of this sheet names a medicine.'),
    other_pharmacy: t('This sheet was made for {pharmacy}. Download this pharmacy’s own sheet and use that.'),
    bad_request: refused,
    bad_origin: refused,
    signed_out: t('Your session has ended. Sign in again.'),
    password_change_required: t('Choose your own password first.'),
    forbidden: t('Your admin role may not add medicines to a pharmacy.'),
    file_changed: t('The file has changed since you chose it. Choose it again.'),
    failed: t('Something went wrong on the server. Upload the same file again: what is already in is not added twice.'),
    unreachable: t('No answer came back. Check the connection and upload the same file again: what is already in is not added twice.'),
  };
};

const problemWords = (t: Translate): MedicineUploadWords['problems'] => ({
  column_empty: t('This column is blank on every line.'),
  column_pack: t('This column is about a pack such as a box or a strip, so it is not read. Stock and prices must be for one piece.'),
  column_unknown: t('The panel does not know this column name, so the column is not read.'),
  column_repeated: t('An earlier column is for the same thing, so this one is not read.'),
  line_unnamed: t('No medicine is named on this line.'),
  line_total: t('This looks like a total, not a medicine.'),
  cells_shifted: t('There is no column name above this cell. A comma inside another cell may have pushed the line to the right.'),
  letters_lost: t('Some letters were lost when the file was saved. Save it again as “CSV UTF-8”.'),
  text_cut: t('This is longer than {limit} characters, so the end is cut off.', { limit: MAX_TEXT_LENGTH }),
  example_text: t('This is still the text of the example. Write the real one.'),
  ditto_mark: t('This only says “the same as above”. Write it out on this line.'),
  cell_error: t('The spreadsheet shows an error here, not a value. If it is #####, make the column wider and save the sheet again.'),
  name_missing: t('There is no medicine name, so the generic name is used.'),
  generic_missing: t('There is no generic name.'),
  company_missing: t('There is no company name.'),
  company_similar: t('This looks like {about}, which this medicine already has. If they are the same company, the medicine will be listed twice.'),
  form_unknown: t('The app does not know this kind. Write one such as tablet, capsule or syrup. It cannot be changed in the app later.'),
  form_unclear: t('This medicine comes in more than one kind here, and the line does not say which. Write it there. It cannot be changed in the app later.'),
  batch_missing: t('There is no batch number.'),
  batch_lost: t('Excel has changed this batch number and the real one is lost. Type it again as text.'),
  line_batch_differs: t('Line {about} has the same batch number with another date or price, so this one gets a number of its own.'),
  expiry_unreadable: t('This date cannot be read. Write it like 2027-12-31.'),
  expiry_no_year: t('The year is missing. Write the date like 2027-12-31.'),
  expiry_guessed: t('It is not clear which part is the year. Check the date.'),
  expiry_past: t('This medicine has already expired.'),
  expiry_far: t('This date is very far away. Check the year.'),
  stock_missing: t('There is no number here.'),
  stock_unreadable: t('This cannot be read as a number. Write it like 120.'),
  stock_negative: t('Stock cannot be below 0.'),
  stock_too_large: t('This number is too large for one batch.'),
  stock_fraction: t('Stock is counted in whole pieces, so what is after the point is dropped.'),
  stock_words: t('Only the number is read. Count single pieces, not strips or boxes.'),
  line_repeated: t('Line {about} has the same medicine, batch, date and prices, so the two are counted together.'),
  price_missing: t('The price is blank or 0.'),
  price_unreadable: t('This cannot be read as a price. Write it like 12.50.'),
  price_negative: t('A price cannot be below 0.'),
  price_too_large: t('This price is too large.'),
  price_point: t('There are three digits after the point. If this was meant as thousands, write it without the point.'),
  price_loss: t('The purchase price is higher than the sale price.'),
  unit_pack: t('This is a pack. Stock and prices must be for one piece.'),
  threshold_unreadable: t('This number cannot be used as an alert level.'),
  barcode_lost: t('Excel has changed this barcode and the real number is lost. Type it again as text.'),
  barcode_zero: t('A 0 at the front may be missing. Compare it with the box.'),
  barcode_repeated: t('Line {about} has this barcode on another medicine.'),
});

const comparisonWords = (t: Translate): MedicineUploadWords['comparisons'] => ({
  company_similar: t('The company looks like another one of the same medicine.'),
  line_batch_differs: t('The same batch number is on another line with another date or price.'),
  line_repeated: t('The same medicine, batch, date and prices are on another line.'),
  barcode_repeated: t('The same barcode is on another medicine.'),
});

const columnWords = (t: Translate): MedicineUploadWords['columns'] => ({
  name: t('Medicine name'),
  strength: t('Strength'),
  generic: t('Generic name'),
  manufacturer: t('Company'),
  type: t('Kind'),
  batch_no: t('Batch number'),
  expiry_date: t('Expiry date'),
  stock: t('Stock'),
  purchase_price: t('Purchase price'),
  sale_price: t('Sale price'),
  unit: t('Unit'),
  threshold: t('Alert level'),
  barcode: t('Barcode'),
});

/** @param pharmacy the pharmacy's name, said wherever something goes into it. */
export function medicineUploadWords(t: Translate, pharmacy: string): MedicineUploadWords {
  return {
    choose: t('Choose the filled sheet'),
    chooseOther: t('Choose another file'),
    chooseCorrected: t('Choose the corrected sheet'),
    chosen: t('Chosen file: {file}'),
    upload: t('Upload for {pharmacy}', { pharmacy }),
    addAsItIs: t('Add it as it is'),
    working: t('Working… A long sheet can take a minute. Keep this page open.'),
    firstSheet: t('This is the first sheet for this pharmacy. If it has mistakes you get a list of them and nothing is added. The next upload goes in, even with mistakes.'),
    laterSheet: t('A sheet was uploaded for this pharmacy before, so this one goes in even with mistakes.'),

    mistakesTitle: t('Nothing was added. Mistakes found: {count}'),
    mistakesText: t('Fix them in the sheet and upload it again, or add it as it is. Either way the next upload goes in, and the pharmacy can correct the rest later in its app.'),
    addedTitle: t('Added to {pharmacy}. New medicines: {medicines}. Batches: {batches}.', { pharmacy }),
    addedText: t('The pharmacy sees them the next time its app is open with internet.'),
    severalPhones: t('If it uses more than one phone, open the app on each of them with internet today. If one stops updating, sign out on it and sign in again.'),
    leftAlone: t('Batches it already had, left as they were: {count}. Lines: {lines}'),
    addedWithMistakes: t('Mistakes in what was added: {count}. Correct them in the app. Do not upload a corrected sheet: a changed name or batch number would add that stock a second time.'),
    unrecorded: t('The change was made, but it was not written to the activity log.'),
    alreadyIn: t('This sheet is already in {pharmacy}. Nothing was added a second time.', { pharmacy }),
    nothingChangedTitle: t('Nothing was added or changed'),
    nothingChangedText: t('Everything that was read from this sheet is already in {pharmacy}. Change stock or prices in the app.', { pharmacy }),
    nothingChangedMistakes: t('Mistakes in this sheet: {count}. Check those lines in the app. Do not upload a corrected sheet: a changed name or batch number would add that stock a second time.'),
    interruptedTitle: t('It stopped part way. New medicines added: {medicines}. Batches added: {batches}.'),
    interruptedText: t('Upload the same file again. What is already in is not added twice.'),
    refusedTitle: t('The sheet was not added'),
    unknownTitle: t('It is not known whether the sheet went in'),
    refusals: refusalWords(t),

    noPriceTitle: t('Lines without a sale price: {count}'),
    noPriceText: t('Without a price the app would sell them for nothing. Set it in the sheet or, later, in the app. Lines: {lines}'),
    noPriceInText: t('Without a price the app would sell them for nothing. Set it in the app. Lines: {lines}'),
    datesDayFirst: t('Dates like 05/06/2027 were read as day, month, year: 5 June 2027. To be sure, write the year first, like 2027-12-31.'),
    datesMonthFirst: t('Dates like 05/06/2027 were read as month, day, year: 6 May 2027. To be sure, write the year first, like 2027-12-31.'),
    commonTitle: t('Most common mistakes'),
    commonItem: t('{column}: {problem} Number of lines: {count}'),

    listTitle: t('Mistakes, line by line'),
    listShowsAll: t('Showing the first {shown} of {total}. The downloaded list has all of them.'),
    listShowsSome: t('Showing the first {shown} of {total}. The downloaded list has the first {sent}.'),
    download: t('Download this list'),
    lineHeading: t('Line'),
    columnHeading: t('Column'),
    columnNameHeading: t('Column name'),
    writtenHeading: t('In the sheet'),
    problemHeading: t('What is wrong'),
    storedHeadings: { not_in: t('What goes in'), in: t('What went in'), changed_nothing: t('Read as') },
    columns: columnWords(t),
    wholeLine: t('Whole line'),
    packColumn: t('Pack'),
    unknownColumn: t('Unknown name'),
    noColumn: t('No name'),
    blank: t('(empty)'),
    leftEmpty: t('Left empty'),
    leftOut: t('Left out'),
    notRead: t('Not read'),
    readAsItIs: t('Read as it is'),
    genericName: t('The generic name'),
    ownLevel: t('The pharmacy’s own level'),
    problems: problemWords(t),
    comparisons: comparisonWords(t),
    columnAbsent: t('The sheet does not have this column.'),
  };
}
