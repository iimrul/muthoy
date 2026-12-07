import { describe, expect, it } from "vitest";
import {
  LIVE_TEXT_EMPTY_REPEAT_MS,
  liveTextResultKey,
  toOcrTextLines,
  uprightFrameSize,
  type LiveTextResult,
} from "./liveTextFrame";

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const genericBlock = {
  lines: [
    { lineText: "Paracetamol 500 mg", lineFrame: box(42, 200, 280, 22) },
    { lineText: "   ", lineFrame: box(0, 0, 4, 4) },
  ],
};

const napaFrame: LiveTextResult = {
  resultText: "Napa Extra\nParacetamol 500 mg",
  blocks: [{ lines: [{ lineText: "Napa Extra", lineFrame: box(40, 120, 300, 64) }] }, genericBlock],
};

describe("toOcrTextLines", () => {
  it("flattens every block's lines in reading order with their heights", () => {
    expect(toOcrTextLines(napaFrame)).toEqual([
      { text: "Napa Extra", height: 64 },
      { text: "Paracetamol 500 mg", height: 22 },
    ]);
  });

  it("drops blank lines and never reports a negative height", () => {
    const lines = toOcrTextLines({
      resultText: "x",
      blocks: [{ lines: [{ lineText: "Flacol", lineFrame: box(0, 0, 10, -3) }, { lineText: "", lineFrame: box(0, 0, 1, 1) }] }],
    });
    expect(lines).toEqual([{ text: "Flacol", height: 0 }]);
  });

  it("returns no lines for an empty reading", () => {
    expect(toOcrTextLines({ resultText: "", blocks: [] })).toEqual([]);
  });

  it("adds each line's centre as fractions of the upright frame when its size is known", () => {
    const centred = (cx: number, cy: number) => ({ ...box(0, 0, 100, 40), boundingCenterX: cx, boundingCenterY: cy });
    const lines = toOcrTextLines(
      { resultText: "x", blocks: [{ lines: [
        { lineText: "Napa 500mg", lineFrame: centred(480, 512) },
        { lineText: "Progut MUPS", lineFrame: centred(96, 1152) },
      ] }] },
      { width: 960, height: 1280 },
    );
    expect(lines).toEqual([
      { text: "Napa 500mg", height: 40, center: { x: 0.5, y: 0.4 } },
      { text: "Progut MUPS", height: 40, center: { x: 0.1, y: 0.9 } },
    ]);
  });

  it("gives no centre when the box has none, the frame size is unknown, or the centre falls outside the frame", () => {
    const outside = { ...box(0, 0, 10, 10), boundingCenterX: 2_000, boundingCenterY: 10 };
    const result: LiveTextResult = { resultText: "x", blocks: [{ lines: [
      { lineText: "No centre", lineFrame: box(0, 0, 10, 10) },
      { lineText: "Elsewhere", lineFrame: outside },
    ] }] };
    expect(toOcrTextLines(result, { width: 960, height: 1280 })).toEqual([
      { text: "No centre", height: 10 },
      { text: "Elsewhere", height: 10 },
    ]);
    expect(toOcrTextLines(result, { width: 0, height: 0 })[1]).toEqual({ text: "Elsewhere", height: 10 });
  });
});

describe("uprightFrameSize", () => {
  it("swaps a sideways frame (a phone held upright sees the world sideways)", () => {
    expect(uprightFrameSize(1280, 960, "right")).toEqual({ width: 960, height: 1280 });
    expect(uprightFrameSize(1280, 960, "left")).toEqual({ width: 960, height: 1280 });
    expect(uprightFrameSize(1280, 960, "landscapeLeft")).toEqual({ width: 960, height: 1280 });
    expect(uprightFrameSize(1280, 960, "landscapeRight")).toEqual({ width: 960, height: 1280 });
  });

  it("keeps an upright or upside-down frame as it is", () => {
    expect(uprightFrameSize(960, 1280, "up")).toEqual({ width: 960, height: 1280 });
    expect(uprightFrameSize(960, 1280, "down")).toEqual({ width: 960, height: 1280 });
    expect(uprightFrameSize(960, 1280, undefined)).toEqual({ width: 960, height: 1280 });
  });
});

describe("liveTextResultKey", () => {
  it("gives a repeated (cached) result the same key", () => {
    const repeat: LiveTextResult = JSON.parse(JSON.stringify(napaFrame));
    expect(liveTextResultKey(repeat, 5_000)).toBe(liveTextResultKey(napaFrame, 1_000));
  });

  it("tells two real readings of the same text apart by a one-pixel box move", () => {
    const moved: LiveTextResult = {
      ...napaFrame,
      blocks: [{ lines: [{ lineText: "Napa Extra", lineFrame: box(41, 120, 300, 64) }] }, genericBlock],
    };
    expect(liveTextResultKey(moved, 1_000)).not.toBe(liveTextResultKey(napaFrame, 1_000));
  });

  it("tells readings apart by text even when the boxes match", () => {
    const other: LiveTextResult = { ...napaFrame, resultText: "Napa Extend\nParacetamol 665 mg" };
    expect(liveTextResultKey(other, 1_000)).not.toBe(liveTextResultKey(napaFrame, 1_000));
  });

  it("passes 'nothing in view' on once per repeat window", () => {
    const empty: LiveTextResult = { resultText: "", blocks: [] };
    const start = 10 * LIVE_TEXT_EMPTY_REPEAT_MS;
    expect(liveTextResultKey(empty, start)).toBe(liveTextResultKey(empty, start + LIVE_TEXT_EMPTY_REPEAT_MS - 1));
    expect(liveTextResultKey(empty, start + LIVE_TEXT_EMPTY_REPEAT_MS)).not.toBe(liveTextResultKey(empty, start));
  });

  it("never gives an empty reading the same key as a reading with text", () => {
    const empty: LiveTextResult = { resultText: "", blocks: [] };
    expect(liveTextResultKey(empty, 0)).not.toBe(liveTextResultKey(napaFrame, 0));
  });
});
