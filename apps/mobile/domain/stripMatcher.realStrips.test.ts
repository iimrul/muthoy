import { describe, expect, it } from "vitest";
import { linesInsideGuide } from "./scanGuide";
import { buildStripIndex, matchStrip, type OcrTextLine, type ScanVocabularyEntry } from "./stripMatcher";
import { createScanSession, stepScanSession, type ScanSessionAction } from "./stripScanSession";

// REAL OCR: the founder's three photos (2026-12-07; 1200 x 1600 px) read on his
// Galaxy A04s by the same ML Kit recognizer the live scanner uses
// (react-native-vision-camera-ocr-plus). Lines exactly as ML Kit returned them,
// misreads included ("500 rmg", "Fiaco", "OsMc0RSaine"); centre as fractions of
// the photo, height in photo pixels. The big Bengali print returns no lines.
const ORSALINE_SACHET: OcrTextLine[] = [
  { text: "SM", height: 33, center: { x: 0.294, y: 0.696 } },
  { text: "SMC", height: 45, center: { x: 0.509, y: 0.336 } },
  { text: "OsMc0RSaine", height: 14, center: { x: 0.716, y: 0.680 } },
];
const NAPA_EXTRA_STRIP: OcrTextLine[] = [
  { text: "9EKICO", height: 26, center: { x: 0.226, y: 0.341 } },
  { text: "PHARA", height: 24, center: { x: 0.228, y: 0.352 } },
  { text: "MANo. 186-480-UUD", height: 58, center: { x: 0.488, y: 0.290 } },
  { text: "a Extra", height: 106, center: { x: 0.313, y: 0.400 } },
  { text: "amol 500 1rig &", height: 59, center: { x: 0.296, y: 0.450 } },
  { text: "feine 65 mg", height: 49, center: { x: 0.271, y: 0.484 } },
  { text: "io.186480-006", height: 57, center: { x: 0.278, y: 0.513 } },
  { text: "ra", height: 50, center: { x: 0.217, y: 0.616 } },
  { text: "3010001904", height: 31, center: { x: 0.524, y: 0.347 } },
  { text: "BEXIMCO", height: 29, center: { x: 0.666, y: 0.342 } },
  { text: "PHARIMA", height: 28, center: { x: 0.672, y: 0.355 } },
  { text: "Napa Extra", height: 137, center: { x: 0.682, y: 0.407 } },
  { text: "Mig. Lic", height: 36, center: { x: 0.841, y: 0.296 } },
  { text: "Paracetamol 500 rmg &", height: 70, center: { x: 0.675, y: 0.454 } },
  { text: "Calteine 65 mg", height: 60, center: { x: 0.687, y: 0.486 } },
  { text: "M Lic. No. 379 & 119", height: 63, center: { x: 0.693, y: 0.517 } },
  { text: "Napa Extra", height: 111, center: { x: 0.498, y: 0.624 } },
  { text: "Paracetarmol 500 ng &", height: 64, center: { x: 0.485, y: 0.666 } },
  { text: "Cafeine 65 mg", height: 40, center: { x: 0.489, y: 0.695 } },
  { text: "Nap", height: 89, center: { x: 0.810, y: 0.637 } },
  { text: "Paraceta", height: 41, center: { x: 0.812, y: 0.676 } },
  { text: "Calfe", height: 34, center: { x: 0.837, y: 0.702 } },
];
const FLACOL_STRIP: OcrTextLine[] = [
  { text: "Simethicone USP 40 mg", height: 51, center: { x: 0.507, y: 0.209 } },
  { text: "Sugar free Chewable tablet", height: 46, center: { x: 0.531, y: 0.268 } },
  { text: "Fiaco", height: 92, center: { x: 0.463, y: 0.551 } },
  { text: "Flacol", height: 84, center: { x: 0.893, y: 0.372 } },
  { text: "Simethi", height: 42, center: { x: 0.852, y: 0.420 } },
  { text: "Sue", height: 35, center: { x: 0.816, y: 0.471 } },
  { text: "ee Chew", height: 34, center: { x: 0.952, y: 0.481 } },
];

const entry = (overrides: Partial<ScanVocabularyEntry> & { medicineId: string; name: string }): ScanVocabularyEntry => ({
  generic: null,
  manufacturer: null,
  strength: null,
  dosageForm: null,
  requiresPrescription: false,
  isSellable: true,
  ...overrides,
});
// How a shop would save these products.
const NAPA_EXTRA = entry({ medicineId: "napa-extra", name: "Napa Extra", generic: "Paracetamol + Caffeine", strength: "500 mg + 65 mg", dosageForm: "tablet", manufacturer: "Beximco Pharmaceuticals" });
const NAPA = entry({ medicineId: "napa", name: "Napa", generic: "Paracetamol", strength: "500 mg", dosageForm: "tablet", manufacturer: "Beximco Pharmaceuticals" });
const FLACOL = entry({ medicineId: "flacol", name: "Flacol", generic: "Simethicone", strength: "40 mg", dosageForm: "tablet" });
const ORSALINE = entry({ medicineId: "orsaline", name: "ORSaline-N", generic: "Oral Rehydration Salts", manufacturer: "SMC" });
const ORSALINE_NO_MAKER = entry({ medicineId: "orsaline", name: "ORSaline-N", generic: "Oral Rehydration Salts" });
// The DEV shop the founder scanned with (its Napa is test data: "ZZT1201 নাপা ৫০০").
const PROGUT_20 = entry({ medicineId: "progut-20", name: "Progut MUPS", generic: "Esomeprazole", strength: "20", dosageForm: "Capsule", manufacturer: "Popular" });
const PROGUT = entry({ medicineId: "progut", name: "Progut MUPS", generic: "Esomeprazole", manufacturer: "Popular" });
const DEV_TEST_NAPA = entry({ medicineId: "zzt-napa", name: "ZZT1201 নাপা ৫০০", generic: "প্যারাসিটামল", dosageForm: "tablet", manufacturer: "বেক্সিমকো ফার্মাসিউটিক্যালস" });
const DEV_SHOP = [PROGUT_20, PROGUT, DEV_TEST_NAPA];

/** What a scanning session does when the same reading arrives twice in a row. */
function scan(shop: ScanVocabularyEntry[], lines: OcrTextLine[]): ScanSessionAction {
  const index = buildStripIndex(shop);
  const first = stepScanSession(createScanSession(), matchStrip(index, lines), 1_000);
  if (first.action.kind !== "idle") return first.action;
  return stepScanSession(first.state, matchStrip(index, lines), 1_200).action;
}
const addedId = (action: ScanSessionAction) => (action.kind === "add" ? action.medicine.medicineId : null);

describe("real strips: the right medicine is added", () => {
  const shop = [NAPA_EXTRA, NAPA, PROGUT_20, FLACOL, ORSALINE];

  it("Napa Extra is added at once (its name is the biggest print, read twice)", () => {
    const first = stepScanSession(createScanSession(), matchStrip(buildStripIndex(shop), NAPA_EXTRA_STRIP), 1_000);
    expect(addedId(first.action)).toBe("napa-extra");
  });

  it("Flacol is added (\"Fiaco\" is the cut-off print beside it)", () => {
    expect(addedId(scan(shop, FLACOL_STRIP))).toBe("flacol");
  });

  it("ORSaline-N is added from its small English print when its maker SMC explains the big logo", () => {
    expect(addedId(scan(shop, ORSALINE_SACHET))).toBe("orsaline");
  });

  it("still works on just the lines the phone's frame shows (founder's A04s geometry)", () => {
    // Measured on the founder's phone: 384 x 828 dp view, 314 dp square; a photo
    // of this shape covers the view like a 3:4 camera frame.
    const inFrame = linesInsideGuide(NAPA_EXTRA_STRIP, 0.75, { width: 384, height: 827.7 }, { x: 35.2, y: 219.2, width: 313.6, height: 313.6 });
    expect(inFrame.length).toBeLessThan(NAPA_EXTRA_STRIP.length);
    expect(addedId(scan(shop, inFrame))).toBe("napa-extra");
  });
});

describe("real strips: never a wrong add", () => {
  it("a Napa Extra strip in a shop that has only plain Napa is offered, not added", () => {
    expect(scan([NAPA, PROGUT_20, FLACOL], NAPA_EXTRA_STRIP)).toEqual({ kind: "choose", options: [NAPA] });
  });

  it("ORSaline-N is offered, not added, when nothing explains the big SMC logo", () => {
    expect(scan([ORSALINE_NO_MAKER, NAPA], ORSALINE_SACHET)).toEqual({ kind: "choose", options: [ORSALINE_NO_MAKER] });
  });

  it.each([
    ["Napa Extra strip", NAPA_EXTRA_STRIP],
    ["Flacol strip", FLACOL_STRIP],
    ["ORSaline sachet", ORSALINE_SACHET],
  ])("in the DEV shop (none of these stocked) the %s adds nothing", (_name, lines) => {
    expect(scan(DEV_SHOP, lines).kind).not.toBe("add");
  });

  it("two stocked medicines in view: the one printed largest is offered, the small one beside it never", () => {
    // Napa Extra is the main print, so it is the one considered; Progut's "20 mg"
    // in view is a strength Napa Extra does not have, so it asks instead of adding.
    const withProgutBeside = [...NAPA_EXTRA_STRIP, { text: "Progut MUPS 20 mg", height: 40, center: { x: 0.12, y: 0.5 } }];
    expect(scan([NAPA_EXTRA, PROGUT_20], withProgutBeside)).toEqual({ kind: "choose", options: [NAPA_EXTRA] });
  });

  it("its own name misread in the big print ('Fiaco') does not stop Flacol when the clean 'Flacol' is the small print", () => {
    // The same real strip held further off: the clean "Flacol" now reads small.
    const farther = FLACOL_STRIP.map((line) => (line.text === "Flacol" ? { ...line, height: 40 } : line));
    expect(addedId(scan([FLACOL, NAPA], farther))).toBe("flacol");
  });

  it("a small 'Progut MUPS 20 mg' beside a real Napa Extra strip is never added", () => {
    const withProgutBeside = [...NAPA_EXTRA_STRIP, { text: "Progut MUPS 20 mg", height: 40, center: { x: 0.12, y: 0.5 } }];
    expect(scan([PROGUT_20, NAPA], withProgutBeside)).toEqual({ kind: "notFound" });
    // No Napa stocked at all: Progut is at most offered, never added.
    expect(scan([PROGUT_20], withProgutBeside).kind).toBe("choose");
  });
});

// The founder's laptop test (2026-12-07), as the live log read it: a large
// "Napa 500mg" in the middle of the frame, "Progut MUPS 20 mg" around it.
describe("main print: the founder's laptop test", () => {
  const progutAround = [0.3, 0.4, 0.5].flatMap((y) => [
    { text: "Progut MUPS 20 mg", height: 40, center: { x: 0.2, y } },
    { text: "Progut MUPS 20 mg", height: 40, center: { x: 0.86, y } },
  ]);

  it.each([
    ["Napa 500mg"],
    ["Napa 500mgurs"], // the strength glued to the next word, as the live log read it
    ["Napa 500 rmg"], // the unit misread, as in the real photo
    ["Napa"], // no strength at all: "napa" is still a brand of this shop
  ])("'%s' in the middle with Progut around it: not found, Progut never added", (napa) => {
    expect(scan(DEV_SHOP, [{ text: napa, height: 120, center: { x: 0.55, y: 0.5 } }, ...progutAround])).toEqual({ kind: "notFound" });
  });

  it("a medicine the shop does not stock at all, with its strength, in the middle: not found", () => {
    // No Napa of any kind in this shop: only the "500" says it is another medicine.
    expect(scan([PROGUT_20, PROGUT], [{ text: "Napa 500mg", height: 120, center: { x: 0.55, y: 0.5 } }, ...progutAround]))
      .toEqual({ kind: "notFound" });
  });

  it("test 2: a large 'Progut MUPS 20 mg' alone is added at once", () => {
    const first = stepScanSession(createScanSession(), matchStrip(buildStripIndex(DEV_SHOP), [
      { text: "Progut MUPS 20 mg", height: 120, center: { x: 0.5, y: 0.45 } },
    ]), 1_000);
    expect(addedId(first.action)).toBe("progut-20");
  });
});
