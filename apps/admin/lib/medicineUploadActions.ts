import 'server-only';

// Migration 51 (founder 2026-12-26) — the field team's sheet goes into a
// pharmacy from the panel. The owner presses nothing.
//
// THE FOUNDER'S RULE, and the only state behind it: "ভুল থাকলে … স্পেসিপিক করে
// বলে দিবে ১ম বার। ২য় বার থেকে আর আটকাবে না". The first sheet of a pharmacy is
// only checked when it holds a mistake, and the database remembers that a sheet
// was checked. From then on a sheet for that pharmacy goes in, mistakes and all.
// A first sheet without a mistake goes straight in. Nobody has to know the rule
// to follow it. The page may ask for one thing only: the check it promised, when
// the answer to a first sheet was lost and nobody has seen its mistakes yet.
//
// WHAT IS STILL REFUSED, at any time, because no later edit in the app could
// put it right: a file that cannot be read, the sheet of another pharmacy, and
// a pharmacy that is closed, read-only by its plan, or without an owner.
//
// ORDER: the permission first, before the request body is even read; then the
// pharmacy; then the file; then the parts, one after the other; then ONE
// awaited record in the panel's log. The record names the admin, the pharmacy
// and the number of lines, never a medicine. (The database keeps its own, with
// the file's fingerprint: admin_medicine_uploads.)
//
// STOPPING PART WAY is safe: a part is whole or not there, and the same file
// sent again adds only what is missing.

import { hash } from 'node:crypto';
import { dhakaBusinessDate } from '@muthoy/utils';
import { type AdminAuditSink } from './adminAudit';
import { recordAdminActionDurably, type AdminAuditDurability } from './adminAuditStore';
import {
  requireAdminPermission,
  type AdminAuthzDeps,
  type AdminEnvironment,
  type AdminSessionContext,
} from './adminAuthz';
import { isUuid } from './adminViews';
import { checkMedicineSheet } from './medicineSheetCheck';
import { planMedicineSheet, type UploadPart } from './medicineSheetPlan';
import { readMedicineSheet, type MedicineSheet } from './medicineSheetRead';
import { lineTally, sheetReport } from './medicineSheetReport';
import {
  addUploadPart,
  readUploadContext,
  recordCheckedSheet,
  type PartAnswer,
  type SheetIdentity,
  type UploadContext,
} from './medicineUploadStore';
import { type MedicineUploadAnswer, type SheetReport, type UploadRefusal } from './medicineUploadTypes';

export interface SheetUpload {
  shopId: string;
  bytes: Uint8Array;
  /** The page said that nothing goes in when this sheet has a mistake. */
  promisedCheck: boolean;
}

export interface MedicineUploadDeps extends AdminAuthzDeps {
  env?: AdminEnvironment;
  now?: () => Date;
  sinks?: readonly AdminAuditSink[];
  /** Injected in tests; production always uses the real store. */
  store?: {
    readUploadContext: typeof readUploadContext;
    recordCheckedSheet: typeof recordCheckedSheet;
    addUploadPart: typeof addUploadPart;
  };
}

const CHECK_ACTION = 'shop_medicines.check';
const ADD_ACTION = 'shop_medicines.add';

interface AuditInput {
  action: typeof CHECK_ACTION | typeof ADD_ACTION;
  outcome: 'success' | 'failure';
  shopId: string | null;
  lineCount?: number;
  reason?: string;
}

/** ONE awaited record. Its keys are lib/adminAudit.ts's allowlist. */
async function audit(session: AdminSessionContext, input: AuditInput, deps: MedicineUploadDeps): Promise<AdminAuditDurability> {
  const entry = {
    actor: session.username,
    actorVerified: true,
    role: session.role,
    action: input.action,
    target: input.shopId ?? 'invalid',
    outcome: input.outcome,
    meta: {
      ...(input.shopId === null ? {} : { shopId: input.shopId }),
      ...(input.lineCount === undefined ? {} : { rowCount: input.lineCount }),
      ...(input.reason === undefined ? {} : { reason: input.reason }),
    },
  };
  const result = deps.sinks ? await recordAdminActionDurably(entry, deps.sinks) : await recordAdminActionDurably(entry);
  return result.durability;
}

interface PartsResult {
  medicinesAdded: number;
  batchesAdded: number;
  alreadyThere: number[];
  /** Every part was in already, so this is the very same file once more. */
  isRepeat: boolean;
  /** Set when a part did not go in; the parts after it were not tried. */
  stopped: { refusal: UploadRefusal } | { error: unknown } | null;
}

/** One part after the other: a later part may use a medicine an earlier one made. */
async function addParts(
  identity: SheetIdentity, parts: readonly UploadPart[], send: typeof addUploadPart,
): Promise<PartsResult> {
  let result: PartsResult = { medicinesAdded: 0, batchesAdded: 0, alreadyThere: [], isRepeat: true, stopped: null };
  for (const part of parts) {
    let answer: PartAnswer;
    try {
      answer = await send({ ...identity, part });
    } catch (error: unknown) {
      return { ...result, stopped: { error } };
    }
    if (answer.status === 'added') {
      result = {
        ...result,
        medicinesAdded: result.medicinesAdded + answer.medicinesAdded,
        batchesAdded: result.batchesAdded + answer.batchesAdded,
        alreadyThere: [...result.alreadyThere, ...answer.alreadyThere],
        isRepeat: false,
      };
    } else if (answer.status === 'already_added') {
      result = { ...result, alreadyThere: [...result.alreadyThere, ...part.batches.map((batch) => batch.line)] };
    } else {
      return { ...result, stopped: { refusal: answer.status } };
    }
  }
  return result;
}

interface Adding {
  identity: SheetIdentity;
  parts: readonly UploadPart[];
  report: SheetReport;
  store: NonNullable<MedicineUploadDeps['store']>;
  /** The one record of what became of it. */
  record: (outcome: AuditInput['outcome'], reason?: string) => Promise<AdminAuditDurability>;
}

async function addSheet({ identity, parts, report, store, record }: Adding): Promise<MedicineUploadAnswer> {
  const { medicinesAdded, batchesAdded, alreadyThere, isRepeat, stopped } = await addParts(identity, parts, store.addUploadPart);
  if (stopped) {
    const isPartWay = batchesAdded > 0;
    await record('failure', isPartWay ? 'interrupted' : 'refusal' in stopped ? stopped.refusal : 'failed');
    if (isPartWay) return { ok: false, code: 'interrupted', medicinesAdded, batchesAdded };
    if ('refusal' in stopped) return { ok: false, code: stopped.refusal };
    throw stopped.error;
  }
  if (batchesAdded === 0) {
    // It left no other trace, and the next sheet must not be taken for the first.
    if (!isRepeat) await store.recordCheckedSheet({ ...identity, lineCount: report.lineCount });
    await record('success', 'nothing_new');
    return { ok: true, status: 'nothing_new', isRepeat, report };
  }
  const durability = await record('success');
  return {
    ok: true, status: 'added', medicinesAdded, batchesAdded, leftAlone: lineTally(alreadyThere), report,
    auditRecorded: durability !== 'failed',
  };
}

type Refused = Extract<MedicineUploadAnswer, { ok: false }>;

/** The sheet, or why it cannot go into this pharmacy. */
function sheetFor(shopId: string, context: UploadContext, bytes: Uint8Array): MedicineSheet | Refused {
  if (context.refusal) return { ok: false, code: context.refusal };
  const sheet = readMedicineSheet(bytes);
  if (!sheet.ok) return { ok: false, code: sheet.reason };
  return sheet.madeFor && sheet.madeFor.shopPrefix !== shopId.slice(0, 8)
    ? { ok: false, code: 'other_pharmacy', madeFor: sheet.madeFor.name }
    : sheet;
}

/**
 * Checks or adds one sheet. Throws only when the caller may not do this, or when
 * the panel could not find out or record what it had to; nothing has gone in then.
 *
 * @param readUpload reads the request; called only once the permission holds.
 */
export async function uploadMedicineSheet(
  readUpload: () => Promise<SheetUpload | null>, deps: MedicineUploadDeps = {},
): Promise<MedicineUploadAnswer> {
  const session = await requireAdminPermission('medicines.upload', deps.env ?? process.env, {
    readAssignment: deps.readAssignment, readAccount: deps.readAccount, sinks: deps.sinks,
  });
  const store = deps.store ?? { readUploadContext, recordCheckedSheet, addUploadPart };
  const upload = await readUpload();
  const shopId = upload && isUuid(upload.shopId) ? upload.shopId.toLowerCase() : null;
  const refuse = async (answer: Refused): Promise<Refused> => {
    await audit(session, { action: ADD_ACTION, outcome: 'failure', shopId, reason: answer.code }, deps);
    return answer;
  };
  if (!upload || shopId === null) return refuse({ ok: false, code: 'bad_request' });

  const context = await store.readUploadContext(shopId, true);
  const sheet = sheetFor(shopId, context, upload.bytes);
  if (!sheet.ok) return refuse(sheet);
  const checked = checkMedicineSheet(sheet, dhakaBusinessDate((deps.now ?? (() => new Date()))()));
  const plan = planMedicineSheet(checked.lines, context.medicines);
  const report = sheetReport(sheet, checked, plan.findings);
  const { lineCount } = report;
  const identity: SheetIdentity = {
    shopId, uploadedBy: session.username, fileSha256: hash('sha256', upload.bytes, 'hex'),
  };

  if (report.findingCount > 0 && (!context.checkedBefore || upload.promisedCheck)) {
    await store.recordCheckedSheet({ ...identity, lineCount });
    await audit(session, { action: CHECK_ACTION, outcome: 'success', shopId, lineCount }, deps);
    return { ok: true, status: 'mistakes', report };
  }
  if (plan.parts.length === 0) return refuse({ ok: false, code: 'nothing_to_add' });
  return addSheet({
    identity, parts: plan.parts, report, store,
    record: (outcome, reason) => audit(session, { action: ADD_ACTION, outcome, shopId, lineCount, reason }, deps),
  });
}
