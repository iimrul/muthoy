import { describe, expect, it } from 'vitest';
import { collectMissingTranslations, createTranslator, ENGLISH } from '../i18n/translate';
import { type SheetFinding } from './medicineSheetCheck';
import { readMedicineSheet } from './medicineSheetRead';
import { medicineUploadWords } from './medicineUploadPresentation';
import { type SheetReport, type UploadOutcome } from './medicineUploadTypes';
import {
  commonProblems, dateNote, findingRow, listNote, mistakesFile, noPriceNote, outcomeMessage, sendAgainWord, sheetPlace,
  type SheetPlace,
} from './medicineUploadView';

const words = medicineUploadWords(ENGLISH, 'Rahim Pharmacy');
const finding = (over: Partial<SheetFinding> = {}): SheetFinding => ({
  line: 12, column: 'stock', letter: 'G', code: 'stock_unreadable', written: 'many', stored: '0', about: null, ...over,
});
const report = (over: Partial<SheetReport> = {}): SheetReport => ({
  lineCount: 40, findings: [finding()], findingCount: 1,
  problems: [{ code: 'stock_unreadable', column: 'stock', count: 1 }],
  noSalePrice: { count: 0, lines: [] }, dates: null, ...over,
});
type ReadOutcome = Extract<UploadOutcome, { ok: true }>;
const added = (over: Partial<Extract<UploadOutcome, { status: 'added' }>> = {}): ReadOutcome => ({
  ok: true, status: 'added', medicinesAdded: 7, batchesAdded: 9, leftAlone: { count: 0, lines: [] },
  report: report({ findings: [], findingCount: 0, problems: [] }), auditRecorded: true, ...over,
});
const nothingNew = (isRepeat: boolean, findingCount = 1): ReadOutcome =>
  ({ ok: true, status: 'nothing_new', isRepeat, report: report({ findingCount }) });

describe('findingRow: one mistake', () => {
  it('is named by the line and the letter of the spreadsheet, and said in words', () => {
    expect(findingRow(finding(), words)).toEqual({
      line: 12, letter: 'G', column: 'Stock', written: 'many',
      problem: 'This cannot be read as a number. Write it like 120.', stored: '0', isMoney: false,
    });
  });

  it('says that a cell is blank instead of showing nothing', () => {
    expect(findingRow(finding({ code: 'stock_missing', written: '' }), words).written).toBe('(empty)');
  });

  it('tells a column that is blank from one that is not in the sheet', () => {
    const blank = findingRow(finding({ line: 1, code: 'column_empty', written: '' }), words);
    const absent = findingRow({ ...finding({ line: 1, code: 'column_empty', written: '' }), letter: undefined }, words);

    expect(blank).toMatchObject({ letter: 'G', problem: 'This column is blank on every line.' });
    expect(absent).toMatchObject({ letter: '', problem: 'The sheet does not have this column.' });
  });

  it.each<[string, Partial<SheetFinding>, string, string]>([
    ['a line that is left out', { code: 'line_unnamed', column: null, letter: undefined }, 'Whole line', 'Left out'],
    ['a column nobody knows', { code: 'column_unknown', column: null, letter: 'I' }, 'Unknown name', 'Not read'],
    ['a column about packs', { code: 'column_pack', column: null, letter: 'I' }, 'Pack', 'Not read'],
    ['a second column for the same', { code: 'column_repeated', column: 'sale_price', letter: 'H' }, 'Sale price', 'Not read'],
    ['a cell with no column name', { code: 'cells_shifted', column: null, letter: 'M' }, 'No name', 'Read as it is'],
    ['an alert level that is no number', { code: 'threshold_unreadable', column: 'threshold' }, 'Alert level', 'The pharmacy’s own level'],
    ['a blank column of names', { code: 'column_empty', column: 'name' }, 'Medicine name', 'The generic name'],
    ['any other cell', { code: 'generic_missing', column: 'generic' }, 'Generic name', 'Left empty'],
  ])('says which column and what goes in for %s', (_what, over, column, stored) => {
    expect(findingRow(finding({ ...over, stored: null }), words)).toMatchObject({ column, stored });
  });

  // The app's edit screens have a field for every other column of the sheet
  // (apps/mobile app/inventory/edit-medicine.tsx and edit-batch.tsx).
  it.each(['form_unknown', 'form_unclear'] as const)('says of %s that the app cannot correct it later', (code) => {
    expect(findingRow(finding({ code, column: 'type', letter: 'E' }), words).problem)
      .toMatch(/ It cannot be changed in the app later\.$/);
  });

  it('names the other line or company it is about', () => {
    expect(findingRow(finding({ code: 'line_repeated', about: '4' }), words).problem).toContain('Line 4 has the same');
    expect(findingRow(finding({ code: 'company_similar', column: 'manufacturer', about: 'Square' }), words).problem)
      .toContain('This looks like Square');
  });

  it('marks an amount, for the money font', () => {
    expect(findingRow(finding({ code: 'price_unreadable', column: 'sale_price', stored: '৳0.00', isMoney: true }), words))
      .toMatchObject({ stored: '৳0.00', isMoney: true });
  });
});

describe('outcomeMessage', () => {
  it('after the first sheet: nothing went in, how many mistakes, and what to do', () => {
    const message = outcomeMessage({ ok: true, status: 'mistakes', report: report({ findingCount: 37 }) }, words);

    expect(message).toMatchObject({ tone: 'attention', title: 'Nothing was added. Mistakes found: 37' });
    expect(message.paragraphs.join(' ')).toContain('Fix them in the sheet and upload it again');
  });

  it('after medicines went in: where, how many, and how they reach the phones', () => {
    const message = outcomeMessage(added(), words);

    expect(message).toMatchObject({ tone: 'good', title: 'Added to Rahim Pharmacy. New medicines: 7. Batches: 9.' });
    expect(message.paragraphs).toHaveLength(2);
    expect(message.paragraphs[1]).toContain('more than one phone');
  });

  it('also says what was left alone, what went in wrong, and that the log missed it', () => {
    const text = outcomeMessage(added({
      leftAlone: { count: 3, lines: [2, 5, 9] }, report: report({ findingCount: 4 }), auditRecorded: false,
    }), words).paragraphs.join('\n');

    expect(text).toContain('left as they were: 3. Lines: 2, 5, 9');
    expect(text).toContain('Mistakes in what was added: 4. Correct them in the app.');
    expect(text).toContain('it was not written to the activity log');
  });

  it('when this very sheet was in already: that, and the mistakes nobody may have seen', () => {
    const again = (findingCount: number) => outcomeMessage(nothingNew(true, findingCount), words);

    expect(again(0)).toEqual({
      tone: 'info', title: 'This sheet is already in Rahim Pharmacy. Nothing was added a second time.', paragraphs: [],
    });
    expect(again(4).paragraphs.join(' ')).toContain('Mistakes in what was added: 4. Correct them in the app.');
  });

  it('when another sheet held nothing new: that nothing changed, and where to change it', () => {
    expect(outcomeMessage(nothingNew(false, 0), words)).toEqual({
      tone: 'info',
      title: 'Nothing was added or changed',
      paragraphs: ['Everything that was read from this sheet is already in Rahim Pharmacy. Change stock or prices in the app.'],
    });
  });

  // A line that names no medicine is not in the pharmacy, so nothing may say that the whole sheet is.
  it('and when that sheet had mistakes: how many, and that the app is the place to look', () => {
    const { paragraphs } = outcomeMessage(nothingNew(false, 4), words);

    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[1]).toMatch(/^Mistakes in this sheet: 4\. Check those lines in the app\. Do not upload a corrected sheet/);
  });

  it('when it stopped part way: what went in, and that the same file finishes it', () => {
    const message = outcomeMessage({ ok: false, code: 'interrupted', medicinesAdded: 300, batchesAdded: 500 }, words);

    expect(message).toMatchObject({
      tone: 'problem', title: 'It stopped part way. New medicines added: 300. Batches added: 500.',
    });
    expect(message.paragraphs).toEqual(['Upload the same file again. What is already in is not added twice.']);
  });

  it.each(['failed', 'unreachable'] as const)('never claims to know what happened when the answer is %s', (code) => {
    const message = outcomeMessage({ ok: false, code }, words);

    expect(message.title).toBe('It is not known whether the sheet went in');
    expect(message.paragraphs.join(' ')).toContain('what is already in is not added twice');
  });

  it('when it was refused: that nothing went in, and why', () => {
    expect(outcomeMessage({ ok: false, code: 'other_pharmacy', madeFor: 'Karim Pharmacy' }, words)).toEqual({
      tone: 'problem', title: 'The sheet was not added',
      paragraphs: ['This sheet was made for Karim Pharmacy. Download this pharmacy’s own sheet and use that.'],
    });
    expect(outcomeMessage({ ok: false, code: 'too_many_lines' }, words).paragraphs[0]).toContain('more than 5,000 lines');
    expect(outcomeMessage({ ok: false, code: 'too_large' }, words).paragraphs[0]).toContain('larger than 2 MB');
  });

  it('still says something for a code it has never heard of', () => {
    expect(outcomeMessage({ ok: false, code: 'constructor' } as unknown as UploadOutcome, words))
      .toEqual(outcomeMessage({ ok: false, code: 'failed' }, words));
  });
});

describe('the notes about a report', () => {
  it('points at lines without a sale price, naming the first of them', () => {
    expect(noPriceNote(report(), 'not_in', words)).toBeNull();
    expect(noPriceNote(report({ noSalePrice: { count: 2, lines: [3, 8] } }), 'not_in', words)).toEqual({
      title: 'Lines without a sale price: 2', text: expect.stringMatching(/Lines: 3, 8$/) as string,
    });
    expect(noPriceNote(report({ noSalePrice: { count: 90, lines: [3, 8] } }), 'not_in', words)?.text).toMatch(/Lines: 3, 8 …$/);
  });

  it('says where to set that price: the sheet is of no more use once it went in', () => {
    const note = (place: SheetPlace) => noPriceNote(report({ noSalePrice: { count: 2, lines: [3, 8] } }), place, words);

    expect(note('not_in')?.text).toContain('Set it in the sheet or, later, in the app.');
    expect(note('in')?.text).toContain('Set it in the app.');
    // Nothing of that sheet went in, so nothing is sold at its prices.
    expect(note('changed_nothing')).toBeNull();
  });

  it('says how a date that could be read both ways was read', () => {
    expect(dateNote(report(), words)).toBeNull();
    expect(dateNote(report({ dates: 'day_first' }), words)).toContain('5 June 2027');
    expect(dateNote(report({ dates: 'month_first' }), words)).toContain('6 May 2027');
  });

  it('sums up a long list by kind of mistake, and leaves a short one alone', () => {
    const problems: SheetReport['problems'] = [
      { code: 'stock_unreadable', column: 'stock', count: 20 }, { code: 'line_unnamed', column: null, count: 5 },
    ];

    expect(commonProblems(report({ findingCount: 25, problems }), words)).toEqual([
      'Stock: This cannot be read as a number. Write it like 120. Number of lines: 20',
      'Whole line: No medicine is named on this line. Number of lines: 5',
    ]);
    expect(commonProblems(report({ findingCount: 9, problems }), words)).toEqual([]);
    expect(commonProblems(report({ findingCount: 25, problems: problems.slice(0, 1) }), words)).toEqual([]);
  });

  it('does not call a mistake common that was made once', () => {
    const once: SheetReport['problems'] = [
      { code: 'batch_missing', column: 'batch_no', count: 1 }, { code: 'line_unnamed', column: null, count: 1 },
    ];

    expect(commonProblems(report({ findingCount: 12, problems: once }), words)).toEqual([]);
    expect(commonProblems(report({ findingCount: 13, problems: [{ code: 'stock_missing', column: 'stock', count: 11 }, ...once] }), words))
      .toEqual([expect.stringMatching(/^Stock: .* Number of lines: 11$/)]);
  });

  it.each<[SheetReport['problems'][number]['code'], string]>([
    ['line_repeated', 'The same medicine, batch, date and prices are on another line.'],
    ['line_batch_differs', 'The same batch number is on another line with another date or price.'],
    ['company_similar', 'The company looks like another one of the same medicine.'],
    ['barcode_repeated', 'The same barcode is on another medicine.'],
  ])('sums up %s without naming one line or company for all of them', (code, sentence) => {
    const problems: SheetReport['problems'] = [{ code, column: 'stock', count: 20 }, { code: 'line_unnamed', column: null, count: 5 }];

    expect(commonProblems(report({ findingCount: 25, problems }), words)[0]).toBe('Stock: ' + sentence + ' Number of lines: 20');
  });

  it('never cuts the list short without saying so', () => {
    const findings = Array.from({ length: 300 }, () => finding());

    expect(listNote(report({ findings: findings.slice(0, 9), findingCount: 9 }), 9, words)).toBeNull();
    expect(listNote(report({ findings, findingCount: 300 }), 200, words))
      .toBe('Showing the first 200 of 300. The downloaded list has all of them.');
    expect(listNote(report({ findings, findingCount: 12_345 }), 200, words))
      .toBe('Showing the first 200 of 12,345. The downloaded list has the first 300.');
  });
});

describe('mistakesFile: the list to take along', () => {
  it('has every mistake that was sent, one line each, in a file named after the sheet', () => {
    const findings = [finding(), finding({ line: 13, column: 'sale_price', letter: 'I', code: 'price_missing', written: '', stored: '৳0.00', isMoney: true })];
    const { filename, csv } = mistakesFile(
      { sheetName: 'Rahim stock.CSV', report: report({ findings, findingCount: 2 }), place: 'not_in' }, words,
    );

    expect(filename).toBe('mistakes-Rahim stock.csv');
    expect(csv.split('\r\n').filter(Boolean)).toEqual([
      '\uFEFFLine,Column,Column name,In the sheet,What is wrong,What goes in,not a medicine sheet',
      '12,G,Stock,many,This cannot be read as a number. Write it like 120.,0,',
      '13,I,Sale price,(empty),The price is blank or 0.,৳0.00,',
    ]);
  });

  it.each<[SheetPlace, string]>([['not_in', 'What goes in'], ['in', 'What went in'], ['changed_nothing', 'Read as']])(
    'names its last column like the page does: %s', (place, heading) => {
      const [headings] = mistakesFile({ sheetName: 'a.csv', report: report(), place }, words).csv.split('\r\n');

      expect(headings).toContain(',' + heading + ',not a medicine sheet');
    },
  );

  // "Medicine name" and "Stock" in its first lines once read like a line of headings.
  it.each(['en', 'bn'] as const)('is known for what it is when it is uploaded as a sheet: %s', (language) => {
    const findings = [
      finding({ line: 1, column: 'name', code: 'column_empty', written: '' }), finding({ line: 1, code: 'column_empty', written: '' }),
    ];
    const { csv } = mistakesFile(
      { sheetName: 'a.csv', report: report({ findings }), place: 'not_in' },
      medicineUploadWords(createTranslator(language), 'Rahim Pharmacy'),
    );

    expect(readMedicineSheet(new TextEncoder().encode(csv))).toEqual({ ok: false, reason: 'mistakes_list' });
  });
});

describe('the words themselves', () => {
  const bengali = createTranslator('bn');

  it('are all there in Bengali', () => {
    expect(collectMissingTranslations(() => medicineUploadWords(bengali, 'Rahim Pharmacy')).missing).toEqual([]);
  });

  it.each([['English', words], ['Bengali', medicineUploadWords(bengali, 'Rahim Pharmacy')]])(
    'leave nothing to fill in once a mistake or a refusal is shown: %s', (_language, language) => {
      const problems = (Object.keys(language.problems) as SheetFinding['code'][])
        .map((code) => findingRow(finding({ code, about: '4' }), language).problem);
      const refusals = Object.keys(language.refusals)
        .flatMap((code) => outcomeMessage({ ok: false, code, madeFor: 'X' } as unknown as UploadOutcome, language).paragraphs);
      const common = (Object.keys(language.problems) as SheetFinding['code'][]).flatMap((code) =>
        commonProblems(report({ findingCount: 25, problems: Array(2).fill({ code, column: 'name', count: 2 }) }), language));

      expect(problems.length).toBeGreaterThan(30);
      expect([...problems, ...refusals, ...common].filter((sentence) => !sentence || /[{}…]/.test(sentence))).toEqual([]);
    },
  );
});

describe('sheetPlace: where a sheet is once it was read', () => {
  it.each<[string, ReadOutcome, SheetPlace]>([
    ['a first sheet with mistakes', { ok: true, status: 'mistakes', report: report() }, 'not_in'],
    ['one that went in', added(), 'in'],
    ['one that was in already', nothingNew(true), 'in'],
    ['another one, with nothing new', nothingNew(false), 'changed_nothing'],
  ])('%s', (_what, outcome, place) => {
    expect(sheetPlace(outcome)).toBe(place);
  });
});

describe('sendAgainWord: may the same sheet be sent once more, and what the button says', () => {
  it.each<[string, UploadOutcome, string | null]>([
    ['a first sheet with mistakes', { ok: true, status: 'mistakes', report: report() }, 'Add it as it is'],
    ['one that stopped part way', { ok: false, code: 'interrupted', medicinesAdded: 1, batchesAdded: 2 }, 'Upload for Rahim Pharmacy'],
    ['a failure on the server', { ok: false, code: 'failed' }, 'Upload for Rahim Pharmacy'],
    ['no answer', { ok: false, code: 'unreachable' }, 'Upload for Rahim Pharmacy'],
    ['a session that ended', { ok: false, code: 'signed_out' }, 'Upload for Rahim Pharmacy'],
    ['medicines that went in', added(), null],
    ['nothing new', nothingNew(false), null],
    ['a file that is not a sheet', { ok: false, code: 'excel_file' }, null],
    ['the sheet of another pharmacy', { ok: false, code: 'other_pharmacy', madeFor: 'Karim' }, null],
  ])('after %s', (_what, outcome, label) => {
    expect(sendAgainWord(outcome, words)).toBe(label);
  });
});
