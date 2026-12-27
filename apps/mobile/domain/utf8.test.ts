import { describe, expect, it } from 'vitest';
import { decodeUtf8 } from './utf8';

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** What the platform's own strict decoder says: the text, or null where it refuses. */
function byThePlatform(bytes: Uint8Array): string | null {
  try {
    return strict.decode(bytes);
  } catch {
    return null;
  }
}

function whole(bytes: number[] | Uint8Array): string | null {
  const array = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  return decodeUtf8(array, 0, array.length);
}

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** A small generator with a seed, so a failure can be run again. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

describe('decodeUtf8', () => {
  it('gives back text of one, two, three and four bytes a character', () => {
    for (const text of ['', 'Napa 500 mg', 'Caf\u00e9 \u00b5g', '\u09a8\u09be\u09aa\u09be \u09eb\u09e6\u09e6', 'pill \u{1F48A} end', '\uFFFD']) {
      expect(whole(bytesOf(text))).toBe(text);
    }
  });

  it('reads the first and the last character of every length', () => {
    for (const point of [0x00, 0x7f, 0x80, 0x7ff, 0x800, 0xd7ff, 0xe000, 0xffff, 0x10000, 0x10ffff]) {
      const text = String.fromCodePoint(point);
      expect(whole(bytesOf(text))).toBe(text);
    }
  });

  it('reads only the range it is given', () => {
    const bytes = bytesOf('one\n\u09a6\u09c1\u0987\nthree\n');
    const firstBreak = bytes.indexOf(10);
    const secondBreak = bytes.indexOf(10, firstBreak + 1);

    expect(decodeUtf8(bytes, 0, firstBreak)).toBe('one');
    expect(decodeUtf8(bytes, firstBreak + 1, secondBreak)).toBe('\u09a6\u09c1\u0987');
    expect(decodeUtf8(bytes, secondBreak + 1, secondBreak + 1)).toBe('');
  });

  it('refuses a character that the end of the range cuts, also when the next bytes would finish it', () => {
    const bytes = bytesOf('a\u09a8b');

    expect(decodeUtf8(bytes, 0, 2)).toBeNull();
    expect(decodeUtf8(bytes, 0, 3)).toBeNull();
    expect(decodeUtf8(bytes, 0, 4)).toBe('a\u09a8');
    expect(decodeUtf8(bytesOf('\u{1F48A}'), 0, 3)).toBeNull();
  });

  it.each([
    ['a continuation byte alone', [0x80]],
    ['a continuation byte after a whole character', [0x41, 0xbf]],
    ['two bytes for what fits in one', [0xc0, 0x80]],
    ['two bytes for what fits in one, the other lead', [0xc1, 0xbf]],
    ['three bytes for what fits in two', [0xe0, 0x80, 0x80]],
    ['three bytes for what fits in two, the last such form', [0xe0, 0x9f, 0xbf]],
    ['four bytes for what fits in three', [0xf0, 0x80, 0x80, 0x80]],
    ['four bytes for what fits in three, the last such form', [0xf0, 0x8f, 0xbf, 0xbf]],
    ['the first half of a surrogate pair', [0xed, 0xa0, 0x80]],
    ['the second half of a surrogate pair', [0xed, 0xbf, 0xbf]],
    ['a surrogate pair written as two characters', [0xed, 0xa0, 0xbd, 0xed, 0xb2, 0x8a]],
    ['a character above U+10FFFF', [0xf4, 0x90, 0x80, 0x80]],
    ['a lead byte that no character begins with', [0xf5, 0x80, 0x80, 0x80]],
    ['the byte FF', [0xff]],
    ['a second byte that is no continuation', [0xe2, 0x28, 0xa1]],
    ['a third byte that is no continuation', [0xe2, 0x82, 0x28]],
    ['a lead byte at the very end', [0x41, 0xe2]],
  ])('refuses %s', (_what, bytes) => {
    expect(whole(bytes)).toBeNull();
  });

  it('keeps a NUL and a byte-order mark as the characters they are', () => {
    expect(whole([0x61, 0x00, 0x62])).toBe('a\u0000b');
    expect(whole([0xef, 0xbb, 0xbf, 0x61])).toBe('\uFEFFa');
  });

  it('refuses a range that is not inside the bytes', () => {
    const bytes = bytesOf('abc');

    expect(decodeUtf8(bytes, -1, 2)).toBeNull();
    expect(decodeUtf8(bytes, 0, 4)).toBeNull();
    expect(decodeUtf8(bytes, 2, 1)).toBeNull();
  });

  it('reads a line far longer than one of its own pieces', () => {
    const text = `${'Napa \u09a8\u09be\u09aa\u09be \u{1F48A} '.repeat(700)}end`;

    expect(text.length).toBeGreaterThan(5000);
    expect(whole(bytesOf(text))).toBe(text);
  });

  it('says what the platform says for every one- and two-byte string', () => {
    for (let first = 0; first < 256; first += 1) {
      expect(whole([first])).toBe(byThePlatform(Uint8Array.of(first)));
      for (let second = 0; second < 256; second += 1) {
        const bytes = Uint8Array.of(first, second);
        if (whole(bytes) !== byThePlatform(bytes)) {
          throw new Error(`differs for ${first.toString(16)} ${second.toString(16)}`);
        }
      }
    }
  });

  it('says what the platform says at the edges of three- and four-byte characters', () => {
    const edges = [0x7f, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbf, 0xc0];
    for (const lead of [0xe0, 0xe1, 0xec, 0xed, 0xee, 0xef]) {
      for (let second = 0; second < 256; second += 1) {
        for (const third of edges) {
          const bytes = Uint8Array.of(lead, second, third);
          if (whole(bytes) !== byThePlatform(bytes)) {
            throw new Error(`differs for ${[lead, second, third].map((byte) => byte.toString(16)).join(' ')}`);
          }
        }
      }
    }
    for (const lead of [0xf0, 0xf1, 0xf3, 0xf4, 0xf5]) {
      for (let second = 0; second < 256; second += 1) {
        for (const third of edges) {
          for (const fourth of edges) {
            const bytes = Uint8Array.of(lead, second, third, fourth);
            if (whole(bytes) !== byThePlatform(bytes)) {
              throw new Error(
                `differs for ${[lead, second, third, fourth].map((byte) => byte.toString(16)).join(' ')}`,
              );
            }
          }
        }
      }
    }
  });

  it('says what the platform says for 4,000 made-up byte strings, damaged text among them', () => {
    const next = seeded(20261227);
    const pick = (below: number): number => Math.floor(next() * below);
    const points = [0x41, 0x7f, 0xe9, 0x7ff, 0x9a8, 0xd7ff, 0xe000, 0xfffd, 0x1f48a, 0x10ffff];

    for (let round = 0; round < 4000; round += 1) {
      let bytes: Uint8Array;
      if (round % 2 === 0) {
        bytes = Uint8Array.from({ length: pick(12) }, () => pick(256));
      } else {
        const text = Array.from({ length: 1 + pick(6) }, () => String.fromCodePoint(points[pick(points.length)]!)).join('');
        bytes = bytesOf(text);
        const damage = pick(4);
        if (damage === 1) bytes = bytes.slice(0, pick(bytes.length + 1));
        if (damage === 2) bytes[pick(bytes.length)] = pick(256);
        if (damage === 3) bytes = bytes.slice(pick(bytes.length));
      }
      if (whole(bytes) !== byThePlatform(bytes)) {
        throw new Error(`round ${round} differs for ${Array.from(bytes, (byte) => byte.toString(16)).join(' ')}`);
      }
    }
  });
});
