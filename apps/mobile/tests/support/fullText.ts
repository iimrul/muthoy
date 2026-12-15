// tests/support/fullText.ts — find text that the app's Text splits into runs.
//
// components/ui/Text.tsx gives Bengali its own face: a string that mixes
// Bengali with digits or English ("2টি বিল", "4 মি 05 সে পরে") renders as
// one Text whose Bengali runs are nested Texts. Testing Library's default
// getByText reads an element's OWN text nodes only, so it no longer sees the
// whole sentence. This matcher reads the whole text (nested runs included)
// and picks the innermost element that holds all of it. Both sides are
// compared in NFC, so a decomposed য় in a source file still matches.

type TextMatcher = (content: string, element: Element | null) => boolean;

function matches(expected: string | RegExp, text: string): boolean {
  const shown = text.normalize("NFC");
  if (typeof expected === "string") return shown === expected.normalize("NFC");
  return expected.test(text) || expected.test(shown);
}

/** Matches the innermost element whose whole text is (or contains, for a RegExp) `expected`. */
export function fullText(expected: string | RegExp): TextMatcher {
  return (_content, element) => {
    if (!element || !matches(expected, element.textContent ?? "")) return false;
    return !Array.from(element.children).some((child) => matches(expected, child.textContent ?? ""));
  };
}
