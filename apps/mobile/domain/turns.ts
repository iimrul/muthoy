// domain/turns.ts — work done in turns: a stretch of work gives way to
// whatever waits (a tap, a redraw, a timer) once it has run for its time.
//
// For the loader of the medicine catalogue (db/medicineCatalogLoad.ts), whose
// work is far longer than a phone may be held: it asks `due()` between two
// small pieces of work and rests when the answer is yes. The clock and the
// pause come from the caller, which is how a test drives them.
//
// Pure: no timer, database or native import.

export interface Turns {
  /** True once the work since the last rest has gone on for a turn's time. */
  due(): boolean;
  /** Lets whatever waits run, then starts the clock again. Rejects when the pause does. */
  rest(): Promise<void>;
}

export interface TurnsInput {
  /** Milliseconds from a clock that only runs forward. */
  now: () => number;
  /** Resolves when whatever waited has had its turn. */
  pause: () => Promise<void>;
  /** How long one turn may work before it gives way. */
  budgetMs: number;
}

/** The first turn begins now. The time a pause takes is nobody's turn. */
export function turnsOf(input: TurnsInput): Turns {
  let began = input.now();
  return {
    due: () => input.now() - began >= input.budgetMs,
    rest: async () => {
      await input.pause();
      began = input.now();
    },
  };
}
