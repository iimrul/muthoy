import { describe, expect, it } from "vitest";
import {
  frameToView,
  GUIDE_MARGIN,
  isInsideGuide,
  linesInsideGuide,
  readingInsideGuide,
  type ViewBox,
} from "./scanGuide";
import { buildStripIndex, matchStrip, type OcrTextLine, type ScanVocabularyEntry } from "./stripMatcher";
import { createScanSession, stepScanSession } from "./stripScanSession";

// A Galaxy A04s held upright: a 360 x 800 dp camera view, the guide square
// (280 dp, w-full inside p-10) a little above the middle, and a 4:3 frame turned
// upright (aspect 0.75). The preview covers the view: the frame is drawn 600 dp
// wide, so 120 dp of it on each side is never on screen.
const VIEW = { width: 360, height: 800 };
const GUIDE: ViewBox = { x: 40, y: 196, width: 280, height: 280 };
const ASPECT = 0.75;

const line = (text: string, x: number, y: number, height = 40): OcrTextLine => ({ text, height, center: { x, y } });

describe("frameToView ('cover' preview)", () => {
  it("crops a frame wider than the view equally on both sides", () => {
    expect(frameToView({ x: 0.5, y: 0.5 }, ASPECT, VIEW)).toEqual({ x: 180, y: 400 });
    expect(frameToView({ x: 0, y: 0 }, ASPECT, VIEW)).toEqual({ x: -120, y: 0 });
    expect(frameToView({ x: 1, y: 1 }, ASPECT, VIEW)).toEqual({ x: 480, y: 800 });
  });

  it("crops a frame taller than the view equally top and bottom", () => {
    const wide = { width: 800, height: 360 };
    const centre = frameToView({ x: 0.5, y: 0.5 }, ASPECT, wide);
    expect(centre.x).toBeCloseTo(400);
    expect(centre.y).toBeCloseTo(180);
    expect(frameToView({ x: 0, y: 0 }, ASPECT, wide).x).toBeCloseTo(0);
    expect(frameToView({ x: 0, y: 0 }, ASPECT, wide).y).toBeLessThan(0);
  });
});

describe("isInsideGuide", () => {
  it("keeps the middle of the guide", () => {
    expect(isInsideGuide({ x: 0.5, y: 0.42 }, ASPECT, VIEW, GUIDE)).toBe(true);
  });

  it("refuses text the phone does not even show (beside the visible area)", () => {
    expect(isInsideGuide({ x: 0.1, y: 0.42 }, ASPECT, VIEW, GUIDE)).toBe(false);
    expect(isInsideGuide({ x: 0.9, y: 0.42 }, ASPECT, VIEW, GUIDE)).toBe(false);
  });

  it("refuses visible text above or below the guide", () => {
    expect(isInsideGuide({ x: 0.5, y: 0.1 }, ASPECT, VIEW, GUIDE)).toBe(false);
    expect(isInsideGuide({ x: 0.5, y: 0.9 }, ASPECT, VIEW, GUIDE)).toBe(false);
  });

  it("takes the drawn frame line as the limit: just inside reads, just outside never does", () => {
    expect(GUIDE_MARGIN).toBe(0);
    // Guide left edge at 40 dp: 42 dp is in, 38 dp is out.
    expect(isInsideGuide({ x: (42 + 120) / 600, y: 0.42 }, ASPECT, VIEW, GUIDE)).toBe(true);
    expect(isInsideGuide({ x: (38 + 120) / 600, y: 0.42 }, ASPECT, VIEW, GUIDE)).toBe(false);
    // Guide bottom edge at 476 dp.
    expect(isInsideGuide({ x: 0.5, y: 474 / 800 }, ASPECT, VIEW, GUIDE)).toBe(true);
    expect(isInsideGuide({ x: 0.5, y: 478 / 800 }, ASPECT, VIEW, GUIDE)).toBe(false);
  });
});

describe("linesInsideGuide / readingInsideGuide", () => {
  const inside = line("Napa 500mg", 0.5, 0.42);
  const outside = line("Progut MUPS 20 mg", 0.08, 0.3);
  const noCentre: OcrTextLine = { text: "Seclo 20", height: 30 };

  it("drops lines outside the guide and keeps lines without a known centre", () => {
    expect(linesInsideGuide([inside, outside, noCentre], ASPECT, VIEW, GUIDE)).toEqual([inside, noCentre]);
  });

  it("passes a failed recognition (null) through", () => {
    expect(readingInsideGuide(null, ASPECT, VIEW, GUIDE)).toBeNull();
  });

  it("filters nothing when no guide was asked for", () => {
    expect(readingInsideGuide([inside, outside], ASPECT, VIEW, undefined)).toEqual([inside, outside]);
  });

  it("drops the whole reading while the guide or the view is not measured, or the frame size is unknown", () => {
    expect(readingInsideGuide([inside], ASPECT, VIEW, null)).toBeUndefined();
    expect(readingInsideGuide([inside], ASPECT, null, GUIDE)).toBeUndefined();
    expect(readingInsideGuide([inside], ASPECT, { width: 0, height: 800 }, GUIDE)).toBeUndefined();
    expect(readingInsideGuide([inside], 0, VIEW, GUIDE)).toBeUndefined();
    expect(readingInsideGuide([inside], Number.NaN, VIEW, GUIDE)).toBeUndefined();
    expect(readingInsideGuide([inside], ASPECT, VIEW, { ...GUIDE, width: 0 })).toBeUndefined();
  });

  it("reads an empty guide as nothing in view", () => {
    expect(readingInsideGuide([outside], ASPECT, VIEW, GUIDE)).toEqual([]);
  });
});

// The founder's dev-build report (2026-12-07): "Napa 500mg" on a laptop screen
// added Progut MUPS 20 mg. The shop below is the DEV shop's real shape: two
// Progut MUPS rows and its Napa saved as "ZZT1201 নাপা ৫০০".
const entry = (overrides: Partial<ScanVocabularyEntry> & { medicineId: string; name: string }): ScanVocabularyEntry => ({
  generic: null,
  manufacturer: null,
  strength: null,
  dosageForm: null,
  requiresPrescription: false,
  isSellable: true,
  ...overrides,
});
const PROGUT_20 = entry({ medicineId: "progut-20", name: "Progut MUPS", generic: "Esomeprazole", strength: "20", dosageForm: "Capsule", manufacturer: "Popular" });
const PROGUT = entry({ medicineId: "progut", name: "Progut MUPS", generic: "Esomeprazole", manufacturer: "Popular" });
const TEST_NAPA = entry({ medicineId: "zzt-napa", name: "ZZT1201 নাপা ৫০০", generic: "প্যারাসিটামল", dosageForm: "tablet" });
const NAPA = entry({ medicineId: "napa", name: "Napa", generic: "Paracetamol", strength: "500", dosageForm: "tablet", manufacturer: "Beximco" });

/** What a scanning session does with one reading, with or without the guide. */
function firstAction(shop: ScanVocabularyEntry[], lines: OcrTextLine[], useGuide: boolean) {
  const index = buildStripIndex(shop);
  const seen = useGuide ? linesInsideGuide(lines, ASPECT, VIEW, GUIDE) : lines;
  let state = createScanSession();
  let action = stepScanSession(state, matchStrip(index, seen), 1_000);
  state = action.state;
  // A second identical reading: what a weak match or a choice would wait for.
  if (action.action.kind === "idle") action = stepScanSession(state, matchStrip(index, seen), 1_200);
  return action.action;
}

describe("only the guide is read (founder report 2026-12-07)", () => {
  // The laptop also showed "Progut MUPS 20 mg" (a list, a screenshot) — at the
  // edge of the camera frame that the phone's screen does not even show.
  const progutBeside = line("Progut MUPS 20 mg", 0.08, 0.3, 30);
  const napaInGuide = line("Napa 500mg", 0.5, 0.42, 60);

  it("BEFORE: a reading of only the off-screen Progut line adds Progut MUPS", () => {
    const action = firstAction([PROGUT_20, PROGUT, TEST_NAPA], [progutBeside], false);
    expect(action).toMatchObject({ kind: "add", medicine: { medicineId: "progut-20" } });
  });

  it("AFTER: the same reading adds nothing — the line is not in the guide", () => {
    expect(firstAction([PROGUT_20, PROGUT, TEST_NAPA], [progutBeside], true)).toEqual({ kind: "idle" });
  });

  it("AFTER: Napa in the guide with Progut beside it says 'not found' in this shop", () => {
    expect(firstAction([PROGUT_20, PROGUT, TEST_NAPA], [napaInGuide, progutBeside], true)).toEqual({ kind: "notFound" });
  });

  it("AFTER: a shop that stocks Napa gets Napa, not a choice that includes Progut", () => {
    expect(firstAction([PROGUT_20, PROGUT, NAPA], [napaInGuide, progutBeside], true))
      .toMatchObject({ kind: "add", medicine: { medicineId: "napa" } });
    expect(firstAction([PROGUT_20, PROGUT, NAPA], [napaInGuide, progutBeside], false))
      .toMatchObject({ kind: "choose" });
  });
});
