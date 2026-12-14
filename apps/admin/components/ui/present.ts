import type { ReactNode } from 'react';

/**
 * True when an optional slot was given something to show.
 *
 * The kit's optional slots are `ReactNode`, and a caller often writes
 * `note={cond ? 'text' : null}`. Without this an empty wrapper would still be
 * rendered and leave a gap in the layout.
 */
export function isPresent(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== '';
}
