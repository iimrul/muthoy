// A translated sentence with one money figure inside it, the figure set in
// DM Mono like every other amount on the panel (CLAUDE.md rule 6).
//
//   <MoneySentence
//     sentence={t('Best month: {month}, with {amount} received.', { month, amount: MONEY_SLOT })}
//     amount={formatMoney(paisa)}
//   />
//
// `t` fills each placeholder once, so passing MONEY_SLOT as the value leaves
// `{amount}` in the translated sentence; this splits on it and puts the figure
// back as its own span. Pure presentation: the amount arrives already formatted.

import { Fragment } from 'react';

export const MONEY_SLOT = '{amount}';

interface MoneySentenceProps {
  /** Already translated, with MONEY_SLOT where the amount goes. */
  sentence: string;
  /** Already formatted. */
  amount: string;
}

export default function MoneySentence({ sentence, amount }: MoneySentenceProps) {
  const parts = sentence.split(MONEY_SLOT);
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index === 0 ? null : <span className="font-mono">{amount}</span>}
          {part}
        </Fragment>
      ))}
    </>
  );
}
