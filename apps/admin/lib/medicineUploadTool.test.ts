// @vitest-environment jsdom

// The upload tool on a pharmacy's page (founder 2026-12-26), used the way a
// person uses it: choose a file, press a button, read what comes back. Only the
// network is replaced.

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MedicineUploadTool from '../components/pharmacies/MedicineUploadTool';
import { ENGLISH } from '../i18n/translate';
import { type SheetFinding } from './medicineSheetCheck';
import { medicineUploadWords } from './medicineUploadPresentation';
import { type MedicineUploadAnswer, type SheetReport } from './medicineUploadTypes';

const SHOP = '7f3a19c2-1111-4222-8333-444455556666';
const MAX_BYTES = 1000;
const words = medicineUploadWords(ENGLISH, 'Rahim Pharmacy');

const finding = (line: number): SheetFinding => ({
  line, column: 'stock', letter: 'G', code: 'stock_unreadable', written: 'many', stored: '0', about: null,
});
const report = (count: number): SheetReport => ({
  lineCount: count,
  findings: Array.from({ length: count }, (_, index) => finding(index + 2)),
  findingCount: count,
  problems: count === 0 ? [] : [{ code: 'stock_unreadable', column: 'stock', count }],
  noSalePrice: { count: 0, lines: [] },
  dates: null,
});
const mistakes = (count = 1): MedicineUploadAnswer => ({ ok: true, status: 'mistakes', report: report(count) });
const added = (count = 0): MedicineUploadAnswer => ({
  ok: true, status: 'added', medicinesAdded: 7, batchesAdded: 9, leftAlone: { count: 0, lines: [] },
  report: report(count), auditRecorded: true,
});

const fetcher = vi.fn<(path: string, init: RequestInit) => Promise<Response>>();
let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetcher);
  fetcher.mockReset();
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
});

afterEach(async () => {
  await act(async () => root.unmount());
  page.remove();
  vi.unstubAllGlobals();
});

const show = (isFirstSheet = true): Promise<void> => act(async () => {
  root.render(createElement(MedicineUploadTool, { shopId: SHOP, isFirstSheet, maxBytes: MAX_BYTES, words }));
});
const answers = (answer: MedicineUploadAnswer): void => {
  fetcher.mockImplementationOnce(async () => Response.json(answer));
};
const button = (label: string): HTMLButtonElement | undefined =>
  [...page.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
const press = async (label: string): Promise<void> => {
  const target = button(label);
  if (target === undefined) throw new Error('There is no button "' + label + '" in: ' + page.textContent);
  await act(async () => {
    // As a browser does: a press leaves the focus on the button.
    target.focus();
    target.click();
  });
};
const sheet = (text = 'name\nTEST-নাপা\n', name = 'rahim.csv'): File => new File([text], name, { type: 'text/csv' });
const choose = (file: File): Promise<void> => act(async () => {
  const input = page.querySelector<HTMLInputElement>('input[type=file]');
  if (input === null) throw new Error('There is no file input');
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
});
const sent = (call: number, field: string) => (fetcher.mock.calls[call]?.[1].body as FormData).get(field);
const sentText = async (call: number): Promise<string> =>
  new TextDecoder().decode(await (sent(call, 'file') as File).arrayBuffer());
/** The next request stays open until the test ends it. */
function heldAnswer(): { give: (response: Response) => void; lose: () => void } {
  const held = { give: (_response: Response): void => undefined, lose: (): void => undefined };
  fetcher.mockImplementationOnce(() => new Promise((resolve, reject) => {
    held.give = resolve;
    held.lose = () => reject(new TypeError('Failed to fetch'));
  }));
  return held;
}
const rows = (): number => page.querySelectorAll('tbody tr').length;

describe('MedicineUploadTool: before anything is sent', () => {
  it('says what a first sheet does, and offers nothing to send', async () => {
    await show(true);

    expect(page.textContent).toContain(words.firstSheet);
    expect(button(words.choose)).toBeDefined();
    expect(button(words.upload)).toBeUndefined();
  });

  it('says that a later sheet goes in even with mistakes', async () => {
    await show(false);

    expect(page.textContent).toContain(words.laterSheet);
    expect(page.textContent).not.toContain(words.firstSheet);
  });

  it('shows the chosen file and names the pharmacy on the button; choosing sends nothing', async () => {
    await show();
    await choose(sheet());

    expect(page.textContent).toContain('Chosen file: rahim.csv');
    expect(button('Upload for Rahim Pharmacy')).toBeDefined();
    expect(button(words.chooseOther)).toBeDefined();
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('MedicineUploadTool: a first sheet with mistakes', () => {
  beforeEach(async () => {
    await show();
    await choose(sheet());
    answers(mistakes());
    await press(words.upload);
  });

  it('sends the file for this pharmacy and lists the mistakes by line and column', async () => {
    expect(sent(0, 'shopId')).toBe(SHOP);
    await expect(sentText(0)).resolves.toBe('name\nTEST-নাপা\n');
    expect(page.textContent).toContain('Nothing was added. Mistakes found: 1');
    const cells = [...page.querySelectorAll('tbody tr:first-child > *')].map((cell) => cell.textContent);
    expect(cells).toEqual(['2', 'G · Stock', 'many', 'This cannot be read as a number. Write it like 120.', '0']);
    expect(page.querySelector('thead')?.textContent).toContain('What goes in');
  });

  it('moves the reader to the answer', () => {
    expect(document.activeElement?.textContent).toContain('Nothing was added. Mistakes found: 1');
  });

  it('then offers the corrected sheet or the same one as it is, which sends the very same bytes', async () => {
    expect(button(words.chooseCorrected)).toBeDefined();
    answers(added(1));

    await press(words.addAsItIs);

    await expect(sentText(1)).resolves.toBe('name\nTEST-নাপা\n');
    expect(page.textContent).toContain('Added to Rahim Pharmacy. New medicines: 7. Batches: 9.');
    expect(page.querySelector('thead')?.textContent).toContain('What went in');
    expect(document.activeElement?.textContent).toContain('Added to Rahim Pharmacy.');
  });

  it('asks for the check it promised, and for none once the list was shown', async () => {
    answers(added(1));
    await press(words.addAsItIs);

    expect([sent(0, 'checkFirst'), sent(1, 'checkFirst')]).toEqual(['1', null]);
  });

  // The list is what the person corrects the sheet by: only a new one, or another file, takes it away.
  it('keeps the list in sight while the sheet is sent as it is, and when no answer comes', async () => {
    const answer = heldAnswer();
    await press(words.addAsItIs);

    expect(rows()).toBe(1);
    expect(page.textContent).toContain('Nothing was added. Mistakes found: 1');

    await act(async () => answer.lose());
    expect(page.querySelector('[role=alert]')?.textContent).toContain(words.unknownTitle);
    expect(document.activeElement?.textContent).toContain(words.unknownTitle);
    expect(rows()).toBe(1);
    expect(page.querySelector('thead')?.textContent).toContain('What goes in');
  });

  it('puts the old answer away when another file is chosen, and says that this one goes in', async () => {
    await choose(sheet('name\nTEST-Two\n', 'corrected.csv'));

    expect(page.textContent).not.toContain('Mistakes found');
    expect(rows()).toBe(0);
    expect(page.textContent).toContain('Chosen file: corrected.csv');
    expect(page.textContent).toContain(words.laterSheet);
    expect(button(words.upload)).toBeDefined();
  });

  it('gives the list as a file', async () => {
    const saved: { name: string; blob: Blob | null }[] = [];
    let made: Blob | null = null;
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: (blob: Blob) => { made = blob; return 'blob:list'; },
      revokeObjectURL: () => undefined,
    }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      saved.push({ name: this.download, blob: made });
    });

    await press(words.download);

    expect(saved.map((file) => file.name)).toEqual(['mistakes-rahim.csv']);
    await expect(saved[0]?.blob?.text()).resolves.toContain('2,G,Stock,many,This cannot be read as a number. Write it like 120.,0');
    vi.restoreAllMocks();
  });
});

describe('MedicineUploadTool: after the medicines went in', () => {
  it('has nothing left to send, so one press cannot add them again', async () => {
    await show(false);
    await choose(sheet());
    answers(added());
    await press(words.upload);

    expect(page.textContent).toContain('Added to Rahim Pharmacy.');
    expect(button(words.upload)).toBeUndefined();
    expect(button(words.addAsItIs)).toBeUndefined();
    expect(button(words.chooseOther)).toBeDefined();
  });

  it('shows the mistakes of a sheet that was in already: the answer that listed them may be lost', async () => {
    await show(false);
    await choose(sheet());
    answers({ ok: true, status: 'nothing_new', isRepeat: true, report: report(2) });
    await press(words.upload);

    expect(page.textContent).toContain('This sheet is already in Rahim Pharmacy. Nothing was added a second time.');
    expect(rows()).toBe(2);
    expect(page.querySelector('thead')?.textContent).toContain('What went in');
  });

  // A line it left out, or a batch number it could not read, is only in this list.
  it('lists the mistakes of another sheet that held nothing new, without saying that they went in', async () => {
    await show(false);
    await choose(sheet());
    answers({ ok: true, status: 'nothing_new', isRepeat: false, report: report(2) });
    await press(words.upload);

    expect(page.textContent).toContain('Nothing was added or changed');
    expect(rows()).toBe(2);
    expect(page.querySelector('thead')?.textContent).toContain('Read as');
    expect(page.querySelector('thead')?.textContent).not.toMatch(/What (goes|went) in/);
  });
});

describe('MedicineUploadTool: when it goes wrong', () => {
  it('refuses a file that is too large without sending it', async () => {
    await show();
    await choose(sheet('x'.repeat(MAX_BYTES + 1)));
    await press(words.upload);

    expect(page.querySelector('[role=alert]')?.textContent).toContain(words.refusals.too_large);
    expect(fetcher).not.toHaveBeenCalled();
    expect(button(words.upload)).toBeUndefined();
  });

  it('asks for a file again that changed after it was chosen', async () => {
    const changed = sheet();
    changed.arrayBuffer = async () => { throw new DOMException('changed', 'NotReadableError'); };
    await show();
    await choose(changed);
    await press(words.upload);

    expect(page.querySelector('[role=alert]')?.textContent).toContain(words.refusals.file_changed);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('sends the very same bytes again after no answer came', async () => {
    await show();
    await choose(sheet());
    fetcher.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await press(words.upload);
    expect(page.querySelector('[role=alert]')?.textContent).toContain(words.unknownTitle);
    // Nobody knows whether it was looked at, so the promise of a first sheet stays.
    answers(added());

    await press(words.upload);

    await expect(sentText(1)).resolves.toBe('name\nTEST-নাপা\n');
    expect(sent(1, 'checkFirst')).toBe('1');
    expect(page.textContent).toContain('Added to Rahim Pharmacy.');
  });

  it('knows that a sheet which stopped part way was let in, so the next one is not held back', async () => {
    await show();
    await choose(sheet());
    answers({ ok: false, code: 'interrupted', medicinesAdded: 1, batchesAdded: 2 });
    await press(words.upload);
    await choose(sheet('name\nTEST-Two\n', 'other.csv'));

    expect(page.textContent).toContain(words.laterSheet);
  });

  it('sends once however often the button is pressed', async () => {
    const answer = heldAnswer();
    await show();
    await choose(sheet());
    await press(words.upload);
    await press(words.upload);
    await press(words.chooseOther);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(button(words.upload)?.getAttribute('aria-disabled')).toBe('true');

    await act(async () => answer.give(Response.json(added())));
    expect(page.textContent).toContain('Added to Rahim Pharmacy.');
  });

  // A screen reader speaks only what changes in a place that was there before.
  it('says which file was chosen, and that it is working, in one place that is always there', async () => {
    const answer = heldAnswer();
    await show();
    const status = page.querySelector('[role=status]');
    expect(status?.textContent).toBe('');

    await choose(sheet());
    expect(status?.textContent).toBe('Chosen file: rahim.csv');
    await press(words.upload);
    expect(status?.textContent).toBe(words.working);
    await act(async () => answer.give(Response.json(mistakes())));
    expect(status?.textContent).toBe('');
    expect(status?.isConnected).toBe(true);
  });
});

describe('MedicineUploadTool: a long list', () => {
  it('shows the first 200 mistakes and says that the download has them all', async () => {
    await show();
    await choose(sheet());
    answers(mistakes(230));
    await press(words.upload);

    expect(page.querySelectorAll('tbody tr')).toHaveLength(200);
    expect(page.textContent).toContain('Showing the first 200 of 230. The downloaded list has all of them.');
  });
});
