// A translated sentence with money figures inside it, each figure set in DM
// Mono like every other amount on the panel (CLAUDE.md rule 6).
//
// ONE amount:
//
//   <MoneySentence
//     sentence={t('Best month: {month}, with {amount} received.', { month, amount: MONEY_SLOT })}
//     amount={formatMoney(paisa)}
//   />
//
// `t` fills each placeholder once, so passing MONEY_SLOT as the value leaves
// `{amount}` in the translated sentence; the figure goes back there as its own
// span.
//
// SEVERAL amounts, by NAME (2026-12-15): give `t` every value except the
// amounts, so it leaves their placeholders as written, and hand the figures in
// by placeholder name:
//
//   <MoneySentence
//     sentence={t('All shops · {date} (Asia/Dhaka) · gross {gross} less refunds {refunds}', { date })}
//     amounts={{ gross: formatMoney(gross), refunds: formatMoney(refunds) }}
//   />
//
// Each figure goes to ITS OWN placeholder, wherever the translation puts it,
// so a language that names the refunds before the gross still pairs every
// word with its own amount. A placeholder with no figure is left as written,
// the way `t` leaves one with no value. Only the figures are in the money
// face; the words and any date around them are not.
//
// Pure presentation: every amount arrives already formatted.

import { Fragment } from 'react';

export const MONEY_SLOT = '{amount}';

/** A `{name}` placeholder, the same shape `t` fills (i18n/translate.ts). */
const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/;

type MoneySentenceProps =
  | {
      /** Already translated, with MONEY_SLOT where the amount goes. */
      sentence: string;
      /** Already formatted. */
      amount: string;
      amounts?: never;
    }
  | {
      /** Already translated, each money placeholder left unfilled. */
      sentence: string;
      amount?: never;
      /** Already formatted, by placeholder name: `gross` fills `{gross}`. */
      amounts: Readonly<Record<string, string>>;
    };

/** Words, then the figure that follows them (null after the last words). */
interface Piece {
  text: string;
  figure: string | null;
}

/**
 * The sentence cut at every placeholder that has a figure. A placeholder with
 * none stays in the words, so two pieces of text never sit side by side.
 */
function piecesOf(sentence: string, figures: Readonly<Record<string, string>>): Piece[] {
  // Splitting on a pattern with ONE capture group alternates words and names:
  // even indexes are words, odd indexes are the names between them.
  const parts = sentence.split(PLACEHOLDER);
  const pieces: Piece[] = [];
  let text = parts[0] ?? '';
  for (let index = 1; index < parts.length; index += 2) {
    const name = parts[index] ?? '';
    const after = parts[index + 1] ?? '';
    const figure = Object.hasOwn(figures, name) ? figures[name] : undefined;
    if (figure === undefined) {
      text += '{' + name + '}' + after;
    } else {
      pieces.push({ text, figure });
      text = after;
    }
  }
  pieces.push({ text, figure: null });
  return pieces;
}

export default function MoneySentence({ sentence, amount, amounts }: MoneySentenceProps) {
  const figures: Readonly<Record<string, string>> = amounts ?? { amount: amount ?? '' };
  return (
    <>
      {piecesOf(sentence, figures).map((piece, index) => (
        <Fragment key={index}>
          {piece.text}
          {piece.figure === null ? null : <span className="font-mono">{piece.figure}</span>}
        </Fragment>
      ))}
    </>
  );
}
