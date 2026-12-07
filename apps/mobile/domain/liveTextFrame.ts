// domain/liveTextFrame.ts — one frame-processor OCR result -> the strip matcher's
// lines, plus the test for "is this a NEW reading?".
//
// Both functions run inside the camera's frame worklet (native/LiveTextCamera.tsx)
// for every camera frame, so they carry the 'worklet' directive, import nothing
// at runtime and stay allocation-light.

import type { OcrTextLine } from "./stripMatcher";

export interface LiveTextBox {
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * The box centre in the upright image ML Kit read (the plugin hands ML Kit
   * the frame's rotation, so coordinates are upright). The plugin's own x/y are
   * derived oddly; the centre is ML Kit's exact value, so only it is used.
   */
  boundingCenterX?: number;
  boundingCenterY?: number;
}
/** The camera frame's size once turned upright, in pixels. */
export interface UprightFrameSize {
  width: number;
  height: number;
}
export interface LiveTextLine {
  lineText: string;
  lineFrame: LiveTextBox;
}
export interface LiveTextBlock {
  lines: readonly LiveTextLine[];
}
/** The subset of react-native-vision-camera-ocr-plus's RecognizedText used here. */
export interface LiveTextResult {
  resultText: string;
  blocks: readonly LiveTextBlock[];
}

/** How often "nothing readable in view" is passed on (see liveTextResultKey). */
export const LIVE_TEXT_EMPTY_REPEAT_MS = 150;

/**
 * A frame's size once turned upright. VisionCamera reports the sensor's buffer
 * size; a sideways frame ("right"/"left", how a phone held upright sees the
 * world) is rotated before OCR, so its width and height swap — exactly the
 * rotations react-native-vision-camera-ocr-plus applies.
 */
export function uprightFrameSize(width: number, height: number, orientation: string | undefined): UprightFrameSize {
  "worklet";
  const isSideways =
    orientation === "right" || orientation === "left" ||
    orientation === "landscapeLeft" || orientation === "landscapeRight";
  return isSideways ? { width: height, height: width } : { width, height };
}

/**
 * ML Kit lines -> matcher lines: text plus rendered height (the brand is the
 * biggest print), and — when the upright frame size is known — each line's
 * centre as fractions of that frame, so lines outside the on-screen guide can be
 * left out (domain/scanGuide.ts). A centre outside the frame means the reader
 * used another coordinate space; such a line carries no centre rather than a
 * wrong one.
 */
export function toOcrTextLines(result: LiveTextResult, frame?: UprightFrameSize): OcrTextLine[] {
  "worklet";
  const hasFrame = frame !== undefined && frame.width > 0 && frame.height > 0;
  const lines: OcrTextLine[] = [];
  for (const block of result.blocks) {
    for (const line of block.lines) {
      if (line.lineText.trim().length === 0) continue;
      const box = line.lineFrame;
      const next: OcrTextLine = { text: line.lineText, height: Math.max(0, box.height) };
      if (hasFrame && typeof box.boundingCenterX === "number" && typeof box.boundingCenterY === "number") {
        const x = box.boundingCenterX / frame.width;
        const y = box.boundingCenterY / frame.height;
        if (x >= 0 && x <= 1 && y >= 0 && y <= 1) next.center = { x, y };
      }
      lines.push(next);
    }
  }
  return lines;
}

/**
 * The OCR plugin answers EVERY camera frame with its last COMPLETED result, so
 * most frames repeat the previous answer. A repeat must not reach the scan
 * session: it would count as a second, independent sighting, and
 * domain/stripScanSession.ts waits for two before acting on a weak, ambiguous
 * or not-found read. Two real readings of a hand-held strip differ in at least
 * one pixel of some text box; a repeat is identical, so the key is the text plus
 * every line box. A frame where the boxes happen to match exactly is only
 * delayed to the next reading, never counted twice.
 *
 * A reading with no text has no boxes to tell repeats apart, so it gets a key
 * that changes every LIVE_TEXT_EMPTY_REPEAT_MS instead: "nothing in view" is what
 * releases a scanned medicine for re-scanning, and repeating it can never add
 * anything to the cart.
 */
export function liveTextResultKey(result: LiveTextResult, now: number): string {
  "worklet";
  if (result.blocks.length === 0) return `empty:${Math.floor(now / LIVE_TEXT_EMPTY_REPEAT_MS)}`;
  let key = result.resultText;
  for (const block of result.blocks) {
    for (const line of block.lines) {
      const box = line.lineFrame;
      key += `|${box.x},${box.y},${box.width},${box.height}`;
    }
  }
  return key;
}
