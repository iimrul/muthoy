import { describe, expect, it } from 'vitest';
import { isWithinEdits, levenshteinDistance } from './editDistance';

describe('isWithinEdits', () => {
  it.each([
    ['', '', 0, true],
    ['', 'ab', 1, false],
    ['', 'ab', 2, true],
    ['square', 'sqaure', 1, false],
    ['square', 'sqaure', 2, true],
    ['beximco', 'beximcoo', 1, true],
    ['beximco', 'xbeximc', 2, true],
    ['incepta', 'renata', 2, false],
    ['স্কয়ার', 'স্কয়ারর', 1, true],
  ])('"%s" and "%s" within %i: %s', (a, b, most, expected) => {
    expect(isWithinEdits(a, b, most)).toBe(expected);
    expect(isWithinEdits(b, a, most)).toBe(expected);
  });

  it('says the same as the full distance for every short text of three letters', () => {
    const texts = ['', 'a', 'b', 'c'];
    for (let length = 2; length <= 4; length += 1) {
      texts.push(...texts.filter((text) => text.length === length - 1).flatMap((text) => ['a', 'b', 'c'].map((letter) => text + letter)));
    }
    const wrong = texts.flatMap((a) => texts.flatMap((b) => [0, 1, 2, 3]
      .filter((most) => isWithinEdits(a, b, most) !== (levenshteinDistance(a, b) <= most))
      .map((most) => [a, b, most])));

    expect(texts).toHaveLength(121);
    expect(wrong).toEqual([]);
  });
});
