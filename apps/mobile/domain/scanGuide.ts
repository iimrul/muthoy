// domain/scanGuide.ts — the live strip scanner reads only what is inside the
// frame drawn on screen.
//
// Found on the dev build (founder, 2026-12-07): "Napa 500mg" shown on a laptop
// screen added Progut MUPS 20 mg. ML Kit reads the WHOLE camera frame, and the
// preview covers the screen by cropping the frame, so text the seller cannot
// even see (beside the visible area) or that sits far outside the guide square
// reached the matcher. Any medicine of the shop printed anywhere in view —
// another strip on the counter, a list on a screen — could be added.
//
// Each line carries its centre as a fraction of the upright camera frame
// (domain/liveTextFrame.ts). This module maps that point to the screen the way
// VisionCamera's default 'cover' preview draws the frame (scaled until it fills
// the view, overflow cropped equally on both sides) and keeps a line only when
// its centre falls inside the guide square — the drawn line is the limit
// (GUIDE_MARGIN 0: the founder's device test showed a 10% margin pulling in a
// name printed just outside the frame).
//
// Pure: no React, native or DB imports (mirrors domain/fefo.ts).

import type { OcrTextLine } from "./stripMatcher";

/** A point of the upright camera frame, as fractions of its width and height. */
export interface FramePoint {
  x: number;
  y: number;
}
export interface ViewSize {
  width: number;
  height: number;
}
/** The guide square, in the camera view's own coordinates. */
export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How far past the drawn frame a line may sit, as a fraction of the frame's
 * size. 0 (founder, 2026-12-07): text outside the frame line is never read.
 */
export const GUIDE_MARGIN = 0;

const isPositive = (value: number): boolean => Number.isFinite(value) && value > 0;

/**
 * Where a frame point appears on screen. `frameAspect` is the upright frame's
 * width / height; the preview scales the frame until it covers the view.
 */
export function frameToView(point: FramePoint, frameAspect: number, view: ViewSize): FramePoint {
  const scale = Math.max(view.width / frameAspect, view.height);
  const shownWidth = frameAspect * scale;
  const shownHeight = scale;
  return {
    x: point.x * shownWidth + (view.width - shownWidth) / 2,
    y: point.y * shownHeight + (view.height - shownHeight) / 2,
  };
}

/** True when the frame point is shown inside the guide box, grown by `margin` of its size. */
export function isInsideGuide(
  point: FramePoint,
  frameAspect: number,
  view: ViewSize,
  box: ViewBox,
  margin: number = GUIDE_MARGIN,
): boolean {
  const shown = frameToView(point, frameAspect, view);
  const growX = box.width * margin;
  const growY = box.height * margin;
  return (
    shown.x >= box.x - growX &&
    shown.x <= box.x + box.width + growX &&
    shown.y >= box.y - growY &&
    shown.y <= box.y + box.height + growY
  );
}

/**
 * The lines whose centre the camera shows inside the guide. A line without a
 * usable centre (a reader that reports none) is kept, as before this rule.
 */
export function linesInsideGuide(
  lines: readonly OcrTextLine[],
  frameAspect: number,
  view: ViewSize,
  box: ViewBox,
): OcrTextLine[] {
  return lines.filter((line) => !line.center || isInsideGuide(line.center, frameAspect, view, box));
}

/**
 * What one reading may pass on to the scan session.
 *   - null (recognition failed) passes through: it is how failures are counted.
 *   - No guide requested (`box` undefined): every line, as before.
 *   - Guide requested but not measured yet, or no usable frame size: undefined,
 *     meaning DROP the reading — never read beyond a frame that is not placed.
 */
export function readingInsideGuide(
  lines: OcrTextLine[] | null,
  frameAspect: number,
  view: ViewSize | null,
  box: ViewBox | null | undefined,
): OcrTextLine[] | null | undefined {
  if (lines === null) return null;
  if (box === undefined) return lines;
  if (!box || !view || !isPositive(frameAspect) || !isPositive(view.width) || !isPositive(view.height)) {
    return undefined;
  }
  if (!isPositive(box.width) || !isPositive(box.height)) return undefined;
  return linesInsideGuide(lines, frameAspect, view, box);
}
