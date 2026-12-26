// How an answer of the medicine upload reads, on the page and in the file of
// mistakes (founder 2026-12-26). One place, so both say the same thing.
//
// EVERY WORD ARRIVES TRANSLATED. lib/medicineUploadPresentation.ts makes them on
// the server and the page hands them over with their {placeholders} still in
// them, because the numbers are only known once the answer is here.
//
// Pure, and part of the browser's bundle: never the dictionary (i18n/), never a
// server module.

import { formatNumber } from '@muthoy/utils';
import { toCsv } from './adminCsv';
import { type FindingCode, type SheetFinding } from './medicineSheetCheck';
import { type SheetField } from './medicineSheetColumns';
import {
  MISTAKES_TAG, type LineTally, type RefusalCode, type SheetReport, type UploadOutcome,
} from './medicineUploadTypes';

/** Where a sheet is once it was read: what is said about its mistakes depends on it. */
export type SheetPlace = 'not_in' | 'in' | 'changed_nothing';

/** Mistakes said by naming another line or company; a sum of many of them needs a sentence without one. */
export type ComparingCode = 'company_similar' | 'line_batch_differs' | 'line_repeated' | 'barcode_repeated';

export interface MedicineUploadWords {
  // Choosing and sending.
  choose: string;
  chooseOther: string;
  chooseCorrected: string;
  chosen: string;
  upload: string;
  addAsItIs: string;
  working: string;
  firstSheet: string;
  laterSheet: string;
  // What an answer means.
  mistakesTitle: string;
  mistakesText: string;
  addedTitle: string;
  addedText: string;
  severalPhones: string;
  leftAlone: string;
  addedWithMistakes: string;
  unrecorded: string;
  alreadyIn: string;
  nothingChangedTitle: string;
  nothingChangedText: string;
  nothingChangedMistakes: string;
  interruptedTitle: string;
  interruptedText: string;
  refusedTitle: string;
  unknownTitle: string;
  refusals: Readonly<Record<RefusalCode, string>>;
  // Notes about the sheet.
  noPriceTitle: string;
  noPriceText: string;
  noPriceInText: string;
  datesDayFirst: string;
  datesMonthFirst: string;
  commonTitle: string;
  commonItem: string;
  // The list of mistakes.
  listTitle: string;
  listShowsAll: string;
  listShowsSome: string;
  download: string;
  lineHeading: string;
  columnHeading: string;
  columnNameHeading: string;
  writtenHeading: string;
  problemHeading: string;
  storedHeadings: Readonly<Record<SheetPlace, string>>;
  columns: Readonly<Record<SheetField, string>>;
  wholeLine: string;
  packColumn: string;
  unknownColumn: string;
  noColumn: string;
  blank: string;
  leftEmpty: string;
  leftOut: string;
  notRead: string;
  readAsItIs: string;
  genericName: string;
  ownLevel: string;
  problems: Readonly<Record<FindingCode, string>>;
  comparisons: Readonly<Record<ComparingCode, string>>;
  columnAbsent: string;
}

/** A sentence with its {names} filled in; one it has no value for stays as written. */
export function fill(sentence: string, values: Readonly<Record<string, string | number>>): string {
  return sentence.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    return value === undefined ? whole : typeof value === 'number' ? formatNumber(value) : value;
  });
}

const linesText = (tally: LineTally): string => tally.lines.join(', ') + (tally.count > tally.lines.length ? ' …' : '');

export interface FindingRow {
  line: number;
  /** The spreadsheet's letter; '' when no one column is meant, or it is not there. */
  letter: string;
  column: string;
  written: string;
  problem: string;
  stored: string;
  isMoney: boolean;
}

function columnWord({ column, letter, code }: Pick<SheetFinding, 'column' | 'letter' | 'code'>, words: MedicineUploadWords): string {
  if (column !== null) return words.columns[column];
  if (code === 'column_unknown') return words.unknownColumn;
  if (code === 'column_pack') return words.packColumn;
  return letter === undefined ? words.wholeLine : words.noColumn;
}

function problemWord({ code, letter }: Pick<SheetFinding, 'code' | 'letter'>, words: MedicineUploadWords): string {
  return code === 'column_empty' && letter === undefined ? words.columnAbsent : words.problems[code];
}

/** What takes the place of a value that is not kept. */
function storedWord({ code, column }: SheetFinding, words: MedicineUploadWords): string {
  if (code === 'column_unknown' || code === 'column_pack' || code === 'column_repeated') return words.notRead;
  if (code === 'line_unnamed' || code === 'line_total') return words.leftOut;
  if (code === 'cells_shifted') return words.readAsItIs;
  if (code === 'threshold_unreadable') return words.ownLevel;
  return code === 'column_empty' && column === 'name' ? words.genericName : words.leftEmpty;
}

export function findingRow(finding: SheetFinding, words: MedicineUploadWords): FindingRow {
  return {
    line: finding.line,
    letter: finding.letter ?? '',
    column: columnWord(finding, words),
    written: finding.written || words.blank,
    problem: fill(problemWord(finding, words), { about: finding.about ?? '' }),
    stored: finding.stored ?? storedWord(finding, words),
    isMoney: finding.isMoney === true,
  };
}

export interface OutcomeMessage {
  tone: 'good' | 'info' | 'attention' | 'problem';
  title: string;
  paragraphs: string[];
}

function refusalMessage(outcome: Extract<UploadOutcome, { ok: false }>, words: MedicineUploadWords): OutcomeMessage {
  if (outcome.code === 'interrupted') {
    const values = { medicines: outcome.medicinesAdded, batches: outcome.batchesAdded };
    return { tone: 'problem', title: fill(words.interruptedTitle, values), paragraphs: [words.interruptedText] };
  }
  const code = Object.hasOwn(words.refusals, outcome.code) ? outcome.code : 'failed';
  const values: Record<string, string> = outcome.code === 'other_pharmacy' ? { pharmacy: outcome.madeFor } : {};
  return {
    tone: 'problem',
    // The last part sent may have gone in although its answer was lost.
    title: code === 'failed' || code === 'unreachable' ? words.unknownTitle : words.refusedTitle,
    paragraphs: [fill(words.refusals[code], values)],
  };
}

/** What to do about mistakes that are in the pharmacy now. */
const mistakesInApp = ({ findingCount }: SheetReport, words: MedicineUploadWords): string[] =>
  findingCount > 0 ? [fill(words.addedWithMistakes, { count: findingCount })] : [];

function nothingNewMessage(
  { isRepeat, report }: Extract<UploadOutcome, { status: 'nothing_new' }>, words: MedicineUploadWords,
): OutcomeMessage {
  if (isRepeat) return { tone: 'info', title: words.alreadyIn, paragraphs: mistakesInApp(report, words) };
  const { findingCount } = report;
  return {
    tone: 'info',
    title: words.nothingChangedTitle,
    paragraphs: [
      words.nothingChangedText, ...(findingCount > 0 ? [fill(words.nothingChangedMistakes, { count: findingCount })] : []),
    ],
  };
}

/** What happened, and what to do now. */
export function outcomeMessage(outcome: UploadOutcome, words: MedicineUploadWords): OutcomeMessage {
  if (!outcome.ok) return refusalMessage(outcome, words);
  if (outcome.status === 'nothing_new') return nothingNewMessage(outcome, words);
  if (outcome.status === 'mistakes') {
    return {
      tone: 'attention',
      title: fill(words.mistakesTitle, { count: outcome.report.findingCount }),
      paragraphs: [words.mistakesText],
    };
  }
  const { leftAlone, report } = outcome;
  return {
    tone: 'good',
    title: fill(words.addedTitle, { medicines: outcome.medicinesAdded, batches: outcome.batchesAdded }),
    paragraphs: [
      words.addedText,
      words.severalPhones,
      ...(leftAlone.count > 0 ? [fill(words.leftAlone, { count: leftAlone.count, lines: linesText(leftAlone) })] : []),
      ...mistakesInApp(report, words),
      ...(outcome.auditRecorded ? [] : [words.unrecorded]),
    ],
  };
}

/** Problems that are not the sheet's own: the same bytes may well go in now. */
const SHEET_IS_FINE: ReadonlySet<string> = new Set(['interrupted', 'failed', 'unreachable', 'signed_out']);

/**
 * The button that sends the very same sheet once more; null when that would do
 * nothing, so that a press too many cannot follow an upload that went in.
 */
export function sendAgainWord(outcome: UploadOutcome, words: MedicineUploadWords): string | null {
  if (outcome.ok) return outcome.status === 'mistakes' ? words.addAsItIs : null;
  return SHEET_IS_FINE.has(outcome.code) ? words.upload : null;
}

export function sheetPlace(outcome: Extract<UploadOutcome, { ok: true }>): SheetPlace {
  if (outcome.status === 'mistakes') return 'not_in';
  return outcome.status === 'added' || outcome.isRepeat ? 'in' : 'changed_nothing';
}

export function noPriceNote(
  { noSalePrice }: SheetReport, place: SheetPlace, words: MedicineUploadWords,
): { title: string; text: string } | null {
  if (noSalePrice.count === 0 || place === 'changed_nothing') return null;
  return {
    title: fill(words.noPriceTitle, { count: noSalePrice.count }),
    text: fill(place === 'in' ? words.noPriceInText : words.noPriceText, { lines: linesText(noSalePrice) }),
  };
}

export function dateNote(report: SheetReport, words: MedicineUploadWords): string | null {
  if (report.dates === null) return null;
  return report.dates === 'day_first' ? words.datesDayFirst : words.datesMonthFirst;
}

/** A list this long is worth summing up; a shorter one is read at a glance. */
const LONG_LIST = 10;
const COMMON_SHOWN = 5;

export function commonProblems(report: SheetReport, words: MedicineUploadWords): string[] {
  if (report.findingCount <= LONG_LIST || report.problems.length < 2) return [];
  const sentences: Readonly<Record<FindingCode, string>> = { ...words.problems, ...words.comparisons };
  const common = report.problems.filter((problem) => problem.count > 1);
  return common.slice(0, COMMON_SHOWN).map((problem) => fill(words.commonItem, {
    column: columnWord({ ...problem, letter: undefined }, words),
    problem: sentences[problem.code],
    count: problem.count,
  }));
}

/** Null when every mistake is on the page. */
export function listNote(report: SheetReport, shown: number, words: MedicineUploadWords): string | null {
  const { findingCount, findings } = report;
  if (shown >= findingCount) return null;
  const sentence = findings.length === findingCount ? words.listShowsAll : words.listShowsSome;
  return fill(sentence, { shown, total: findingCount, sent: findings.length });
}

/** What a sheet that was read had to say. */
export interface ListedSheet {
  sheetName: string;
  report: SheetReport;
  place: SheetPlace;
}

/**
 * The mistakes as a file for the person who corrects the sheet. The words
 * "Medicine name" and "Stock" stand in it, so its last heading says what it is:
 * lib/medicineSheetRead.ts refuses it by that when it is uploaded by mistake.
 */
export function mistakesFile(
  { sheetName, report, place }: ListedSheet, words: MedicineUploadWords,
): { filename: string; csv: string } {
  return {
    filename: 'mistakes-' + sheetName.replace(/\.[^.]*$/, '') + '.csv',
    csv: toCsv({
      headers: [
        words.lineHeading, words.columnHeading, words.columnNameHeading,
        words.writtenHeading, words.problemHeading, words.storedHeadings[place], MISTAKES_TAG,
      ],
      rows: report.findings.map((finding) => {
        const row = findingRow(finding, words);
        return [String(row.line), row.letter, row.column, row.written, row.problem, row.stored, ''];
      }),
    }),
  };
}
