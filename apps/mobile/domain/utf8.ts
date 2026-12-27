// domain/utf8.ts — the text of a range of bytes, read as strict UTF-8.
//
// For the loader of the medicine catalogue (db/medicineCatalogLoad.ts): the
// file reaches it as bytes, and one line is decoded when it is needed. A text
// of the whole file would have to cross from native code in one piece, and
// one piece of that size holds the phone for most of a second.
//
// Strict means what `new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })`
// means: a form longer than it has to be, half of a surrogate pair, anything
// above U+10FFFF, a byte that begins nothing and a character that is cut off
// are all refused, and nothing is replaced or skipped. The app's own code and
// not the platform's decoder, so that a phone and the tests cannot differ.
//
// Pure: no file, database or native import.

/** UTF-16 units handed to `String.fromCharCode` in one call. */
const UNITS_PER_CALL = 1024;

function isContinuation(byte: number): boolean {
  return (byte & 0xc0) === 0x80;
}

/**
 * The text of `bytes[start, end)`, or null when those bytes are not
 * well-formed UTF-8 or the range is not inside `bytes`. A character that
 * `end` cuts is refused, also when the bytes after `end` would finish it.
 */
export function decodeUtf8(bytes: Uint8Array, start: number, end: number): string | null {
  if (start < 0 || end > bytes.length || start > end) return null;

  let text = "";
  let units: number[] = [];
  let at = start;
  while (at < end) {
    const first = bytes[at] as number;
    let point: number;
    if (first < 0x80) {
      point = first;
      at += 1;
    } else if (first < 0xc2) {
      // A continuation byte, or the lead of a two-byte form of one byte's worth.
      return null;
    } else if (first < 0xe0) {
      if (at + 2 > end) return null;
      const second = bytes[at + 1] as number;
      if (!isContinuation(second)) return null;
      point = ((first & 0x1f) << 6) | (second & 0x3f);
      at += 2;
    } else if (first < 0xf0) {
      if (at + 3 > end) return null;
      const second = bytes[at + 1] as number;
      const third = bytes[at + 2] as number;
      if (!isContinuation(second) || !isContinuation(third)) return null;
      point = ((first & 0x0f) << 12) | ((second & 0x3f) << 6) | (third & 0x3f);
      if (point < 0x800 || (point >= 0xd800 && point <= 0xdfff)) return null;
      at += 3;
    } else if (first < 0xf5) {
      if (at + 4 > end) return null;
      const second = bytes[at + 1] as number;
      const third = bytes[at + 2] as number;
      const fourth = bytes[at + 3] as number;
      if (!isContinuation(second) || !isContinuation(third) || !isContinuation(fourth)) return null;
      point = ((first & 0x07) << 18) | ((second & 0x3f) << 12) | ((third & 0x3f) << 6) | (fourth & 0x3f);
      if (point < 0x10000 || point > 0x10ffff) return null;
      at += 4;
    } else {
      return null;
    }

    if (point < 0x10000) {
      units.push(point);
    } else {
      const above = point - 0x10000;
      units.push(0xd800 | (above >> 10), 0xdc00 | (above & 0x3ff));
    }
    if (units.length >= UNITS_PER_CALL) {
      text += String.fromCharCode(...units);
      units = [];
    }
  }
  return units.length > 0 ? text + String.fromCharCode(...units) : text;
}
