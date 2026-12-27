'use client';

// Choosing a filled sheet, sending it, and reading the answer (founder
// 2026-12-26). It runs in the browser because the mistakes have to be shown
// next to the sheet that was just chosen, without the page being left.
//
// IT DECIDES NOTHING. The route (lib/medicineUploadRoutes.ts) checks the
// Origin, the session, medicines.upload and the file, and the database decides
// whether this is a pharmacy's first sheet. It only passes on what the page
// promised: "nothing goes in while there is a mistake" stays true for the sheet
// it was said about, even if a colleague has uploaded another one meanwhile.
// Every word arrives translated.
//
// "ADD IT AS IT IS" SENDS THE BYTES THAT WERE CHECKED, not the file as it is on
// the disk by then: the server knows a sheet again by its bytes, and that is
// what keeps a repeated upload from adding anything twice.

import { useEffect, useRef, useState } from 'react';
import { sendMedicineSheet } from '../../lib/medicineUploadRequest';
import { type UploadOutcome } from '../../lib/medicineUploadTypes';
import {
  fill, mistakesFile, outcomeMessage, sendAgainWord, sheetPlace, type ListedSheet, type MedicineUploadWords,
} from '../../lib/medicineUploadView';
import Callout from '../ui/Callout';
import Icon from '../ui/Icon';
import MedicineUploadReport from './MedicineUploadReport';

interface MedicineUploadToolProps {
  shopId: string;
  /** No sheet was uploaded for this pharmacy before. */
  isFirstSheet: boolean;
  /** The server's own limit: a larger file is refused here, without being sent. */
  maxBytes: number;
  words: MedicineUploadWords;
}

/** A file that was chosen, or the very bytes of one that was sent. */
interface Sheet {
  name: string;
  content: File | Uint8Array<ArrayBuffer>;
}

/** The number tells the page that an answer is a new one, also when it reads like the last. */
interface Answered {
  id: number;
  outcome: UploadOutcome;
}

interface Upload {
  shopId: string;
  checkFirst: boolean;
  maxBytes: number;
}

async function readAndSend(
  { shopId, checkFirst, maxBytes }: Upload, { name, content }: Sheet,
): Promise<{ outcome: UploadOutcome; sent: Sheet | null }> {
  let bytes: Uint8Array<ArrayBuffer>;
  if (content instanceof Uint8Array) {
    bytes = content;
  } else {
    if (content.size > maxBytes) return { outcome: { ok: false, code: 'too_large' }, sent: null };
    try {
      bytes = new Uint8Array(await content.arrayBuffer());
    } catch {
      // The browser will not read a file that was saved again after it was chosen.
      return { outcome: { ok: false, code: 'file_changed' }, sent: null };
    }
  }
  return { outcome: await sendMedicineSheet({ shopId, bytes, checkFirst }), sent: { name, content: bytes } };
}

/** The server has read this pharmacy's first sheet, whether or not all of it went in. */
const isPastTheFirst = (outcome: UploadOutcome): boolean => outcome.ok || outcome.code === 'interrupted';

function saveFile({ filename, csv }: { filename: string; csv: string }): void {
  const address = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = filename;
  link.click();
  // Not at once: the browser may still be reading it.
  setTimeout(() => URL.revokeObjectURL(address), 10_000);
}

/** The answer. It takes the focus when it comes, so it is seen and read out wherever the reader is. */
function Answer({ outcome, words }: { outcome: UploadOutcome; words: MedicineUploadWords }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const { tone, title, paragraphs } = outcomeMessage(outcome, words);
  return (
    <div ref={box} tabIndex={-1}>
      <Callout tone={tone} title={title} role={tone === 'problem' ? 'alert' : 'status'}>
        {paragraphs.length === 0 ? null : (
          <div className="grid gap-2">
            {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </div>
        )}
      </Callout>
    </div>
  );
}

interface ButtonsProps {
  sheet: Sheet | null;
  outcome: UploadOutcome | null;
  isBusy: boolean;
  words: MedicineUploadWords;
  onChoose: (file: File) => void;
  onSend: (sheet: Sheet) => void;
}

function Buttons({ sheet, outcome, isBusy, words, onChoose, onSend }: ButtonsProps) {
  const picker = useRef<HTMLInputElement>(null);
  const isUntouched = sheet === null && outcome === null;
  const isCorrecting = outcome?.ok === true && outcome.status === 'mistakes';
  const sendWord = outcome === null ? words.upload : sendAgainWord(outcome, words);
  // One of them leads: correcting comes before sending as it is, and nothing is left to do after an upload.
  const isChoosingNext = isCorrecting || (sheet === null && outcome?.ok !== true);
  return (
    <div className="flex flex-wrap gap-3">
      {/* Any file may be chosen: an Excel file hidden from the list would leave
          a person looking for it, and the server says what to do with one. */}
      <input
        ref={picker}
        type="file"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // So that the same file, saved again, counts as a new choice.
          event.currentTarget.value = '';
          if (file !== undefined) onChoose(file);
        }}
      />
      <button
        type="button"
        className="admin-button"
        data-variant={isChoosingNext ? 'primary' : 'secondary'}
        aria-disabled={isBusy}
        onClick={() => {
          if (!isBusy) picker.current?.click();
        }}
      >
        <Icon name="reports" />
        {isUntouched ? words.choose : isCorrecting ? words.chooseCorrected : words.chooseOther}
      </button>
      {sheet === null || sendWord === null ? null : (
        <button
          type="button"
          className="admin-button"
          data-variant={isCorrecting ? 'secondary' : 'primary'}
          aria-disabled={isBusy}
          onClick={() => {
            if (!isBusy) onSend(sheet);
          }}
        >
          <Icon name="arrow-up" />
          {sendWord}
        </button>
      )}
    </div>
  );
}

export default function MedicineUploadTool({ shopId, isFirstSheet, maxBytes, words }: MedicineUploadToolProps) {
  const [isFirst, setIsFirst] = useState(isFirstSheet);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [answer, setAnswer] = useState<Answered | null>(null);
  const [list, setList] = useState<ListedSheet | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const chosen = sheet !== null && answer === null ? fill(words.chosen, { file: sheet.name }) : '';

  const choose = (file: File): void => {
    setSheet({ name: file.name, content: file });
    setAnswer(null);
    setList(null);
  };

  // The last answer and its list stay until there is a new one: the sheet is corrected by them.
  const send = async (toSend: Sheet): Promise<void> => {
    setIsBusy(true);
    const { outcome, sent } = await readAndSend({ shopId, checkFirst: isFirst, maxBytes }, toSend);
    if (isPastTheFirst(outcome)) setIsFirst(false);
    if (outcome.ok) setList({ sheetName: toSend.name, report: outcome.report, place: sheetPlace(outcome) });
    setSheet(sendAgainWord(outcome, words) === null ? null : sent);
    setAnswer((last) => ({ id: (last?.id ?? 0) + 1, outcome }));
    setIsBusy(false);
  };

  return (
    // The grid makes the gaps, so a callout brings none of its own.
    <div className="grid min-w-0 gap-4 [&>.admin-callout]:mt-0">
      {answer === null
        ? <p className="text-small">{isFirst ? words.firstSheet : words.laterSheet}</p>
        : <Answer key={answer.id} outcome={answer.outcome} words={words} />}

      {/* Always there: a screen reader speaks only what changes in a place it knows. */}
      <p role="status" className="break-words text-small font-semibold empty:sr-only">{isBusy ? words.working : chosen}</p>

      <Buttons
        sheet={sheet}
        outcome={answer?.outcome ?? null}
        isBusy={isBusy}
        words={words}
        onChoose={choose}
        onSend={(toSend) => {
          void send(toSend);
        }}
      />

      {list === null ? null : (
        <MedicineUploadReport
          report={list.report}
          place={list.place}
          words={words}
          onDownload={() => saveFile(mistakesFile(list, words))}
        />
      )}
    </div>
  );
}
