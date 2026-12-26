// What the medicine upload answers, for the server that writes it and the page
// that shows it (founder 2026-12-26). Codes only: the sentences, in both
// languages, are lib/medicineUploadPresentation.ts.
//
// Pure, and importable by a client component: types, and a few fixed values.

import { type FindingCode, type SheetFinding } from './medicineSheetCheck';
import { type SheetField } from './medicineSheetColumns';
import { type DateOrder } from './medicineSheetDates';
import { type SheetRefusal } from './medicineSheetRead';

export const MEDICINE_UPLOAD_PATH = '/api/admin/shops/medicines';
export const MEDICINE_TEMPLATE_PATH = '/api/admin/shops/medicines/template';

/** The most mistakes sent to the page; about 3 MB at worst. The true number is always sent with them. */
export const FINDINGS_SENT = 10_000;
/** Line numbers named in one sentence. */
export const LINE_NUMBERS_SHOWN = 50;

/** The last heading of the downloaded list of mistakes: that file is refused as a sheet of medicines. */
export const MISTAKES_TAG = 'not a medicine sheet';

/** Why a pharmacy cannot take an upload (admin_medicine_upload_refusal, migration 51). */
export const UPLOAD_REFUSALS = ['shop_unavailable', 'read_only', 'no_owner'] as const;
export type UploadRefusal = (typeof UPLOAD_REFUSALS)[number];

/** Lines counted in full, with the first LINE_NUMBERS_SHOWN of them named. */
export interface LineTally {
  count: number;
  lines: number[];
}

/** How often one kind of mistake was made in one column. */
export interface ProblemTally {
  code: FindingCode;
  column: SheetField | null;
  count: number;
}

export interface SheetReport {
  /** Lines of the sheet that hold something. */
  lineCount: number;
  /** In the order of the sheet; no more than FINDINGS_SENT. */
  findings: SheetFinding[];
  findingCount: number;
  /** Every mistake counted by kind, the commonest first. */
  problems: ProblemTally[];
  /** Lines that go in at ৳0, which the app lets a pharmacy sell at. */
  noSalePrice: LineTally;
  /** How a date like 05/06/2027 was read; null when the sheet has none. */
  dates: DateOrder | null;
}

export type UploadProblem =
  | UploadRefusal
  | SheetRefusal
  | 'other_pharmacy'
  | 'nothing_to_add'
  | 'bad_request'
  | 'bad_origin'
  | 'signed_out'
  | 'password_change_required'
  | 'forbidden'
  | 'failed';

export type MedicineUploadAnswer =
  /** The first sheet of a pharmacy, with mistakes: nothing was added. */
  | { ok: true; status: 'mistakes'; report: SheetReport }
  | {
    ok: true;
    status: 'added';
    medicinesAdded: number;
    batchesAdded: number;
    /** Batches the pharmacy already had, left exactly as they were. */
    leftAlone: LineTally;
    report: SheetReport;
    auditRecorded: boolean;
  }
  /**
   * Every batch that could be read was already there. A repeat is the very file
   * that had put them in: whoever sends it again may never have seen its mistakes.
   */
  | { ok: true; status: 'nothing_new'; isRepeat: boolean; report: SheetReport }
  /** It stopped part way: sending the same file again adds the rest. */
  | { ok: false; code: 'interrupted'; medicinesAdded: number; batchesAdded: number }
  | { ok: false; code: 'other_pharmacy'; madeFor: string }
  | { ok: false; code: Exclude<UploadProblem, 'other_pharmacy'> };

/** What the page has to show: the server's answer, or why it never got one. */
export type UploadOutcome = MedicineUploadAnswer | { ok: false; code: 'unreachable' | 'file_changed' };
export type RefusalCode = Exclude<Extract<UploadOutcome, { ok: false }>['code'], 'interrupted'>;
