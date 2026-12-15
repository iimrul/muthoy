// components/ui/Text.tsx — the app's one Text. It renders React Native's Text
// and gives Bengali letters the Bengali face (Hind Siliguri) at the weight the
// element asks for, while Latin letters and every digit stay in the element's
// own face: Plus Jakarta Sans, or DM Mono for money (CLAUDE.md rule 6).
// UI polish step 2, founder-approved 2026-12-15.
//
// - Text that is all Bengali (no Latin letter, no digit) swaps its own font
//   class for the matching Bengali class: one element, nothing nested.
// - Mixed text keeps its own class and wraps each Bengali run in a nested Text
//   with the Bengali class, so "2টি বিল" keeps its 2 in Plus Jakarta Sans.
// - A Text that names no font takes the weight of the Text around it, the same
//   face a nested Text inherits natively.
// - font-bangla elements are left exactly as they are.
// Classes only, never a font name (tests/font-tokens.test.ts). TextInput is
// not touched: an input cannot mix faces.

import { createContext, createElement, isValidElement, useContext, type ReactNode } from 'react';
import { Text as NativeText, type TextProps } from 'react-native';
import {
  banglaFaceClass,
  fontFaceOf,
  hasBangla,
  hasLatin,
  scriptRuns,
  type FontFace,
} from '../../i18n/scriptRuns';

const InheritedFace = createContext<FontFace | null>(null);

// One object per face, so a context value only changes when the face does.
const FACES = new Map<string, FontFace>();

function stableFace(face: FontFace): FontFace {
  const key = `${face.family ?? ''}|${face.weight}`;
  const existing = FACES.get(key);
  if (existing) return existing;
  FACES.set(key, face);
  return face;
}

// The family and weight classes a Bengali class replaces when a whole element
// turns Bengali. Other classes (size, colour, layout) are kept as written.
const FONT_CLASS =
  /(^|\s)font-(?:(?:sans|mono)(?:-(?:light|medium|semibold|bold|extrabold))?|light|normal|medium|semibold|bold|extrabold)(?=\s|$)/g;

function withBanglaFace(className: string | undefined, face: FontFace): string {
  const rest = (className ?? '').replace(FONT_CLASS, '$1').replace(/\s+/g, ' ').trim();
  return rest ? `${rest} ${banglaFaceClass(face)}` : banglaFaceClass(face);
}

const isNothing = (child: ReactNode): boolean =>
  child === null || child === undefined || typeof child === 'boolean';

interface Layout {
  readonly className: string | undefined;
  readonly children: readonly ReactNode[];
}

/** How the element's own text is laid out, or null when it needs no change. */
function layoutFor(list: readonly ReactNode[], className: string | undefined, face: FontFace): Layout | null {
  const strings = list.filter((child): child is string => typeof child === 'string');
  if (!strings.some(hasBangla)) return null;
  const onlyText = list.every((child) => typeof child === 'string' || isNothing(child));
  if (onlyText && !strings.some(hasLatin)) {
    return { className: withBanglaFace(className, face), children: list };
  }
  const banglaClass = banglaFaceClass(face);
  const children = list.flatMap((child, index) => {
    if (typeof child !== 'string' || !hasBangla(child)) return [child];
    return scriptRuns(child).map((run, runIndex) =>
      run.bangla
        ? createElement(NativeText, { key: `bn-${index}-${runIndex}`, className: banglaClass }, run.text)
        : run.text,
    );
  });
  return { className, children };
}

export function Text({ className, children, ...rest }: TextProps) {
  const inherited = useContext(InheritedFace);
  const own = fontFaceOf(className);
  const face = stableFace({
    family: own?.family ?? inherited?.family ?? null,
    weight: own ? own.weight : (inherited?.weight ?? 'regular'),
  });
  const list: readonly ReactNode[] = Array.isArray(children) ? children : [children];
  const layout = face.family === 'bangla' ? null : layoutFor(list, className, face);
  const element = layout
    ? createElement(NativeText, { ...rest, className: layout.className }, ...layout.children)
    : createElement(NativeText, { ...rest, className }, children);
  const nestsText = list.some((child) => isValidElement(child) || Array.isArray(child));
  return own && nestsText && face !== inherited
    ? createElement(InheritedFace.Provider, { value: face }, element)
    : element;
}
