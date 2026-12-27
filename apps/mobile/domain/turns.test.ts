import { describe, expect, it } from 'vitest';
import { turnsOf } from './turns';

/** A clock the test moves by hand. */
function clock(): { now: () => number; move: (ms: number) => void } {
  let time = 1000;
  return {
    now: () => time,
    move: (ms) => {
      time += ms;
    },
  };
}

describe('turnsOf', () => {
  it('is not due before the time of a turn is used, and is due once it is', () => {
    const time = clock();
    const turns = turnsOf({ now: time.now, pause: () => Promise.resolve(), budgetMs: 12 });

    expect(turns.due()).toBe(false);
    time.move(11.9);
    expect(turns.due()).toBe(false);
    time.move(0.1);
    expect(turns.due()).toBe(true);
    time.move(50);
    expect(turns.due()).toBe(true);
  });

  it('waits for the pause when it rests, and starts the clock again after it', async () => {
    const time = clock();
    const seen: string[] = [];
    const turns = turnsOf({
      now: time.now,
      pause: async () => {
        seen.push('pause begins');
        // What ran in the pause took its own time: that is not the turn's.
        time.move(400);
        await Promise.resolve();
        seen.push('pause ends');
      },
      budgetMs: 12,
    });
    time.move(30);

    await turns.rest();
    seen.push('rested');

    expect(seen).toEqual(['pause begins', 'pause ends', 'rested']);
    expect(turns.due()).toBe(false);
    time.move(12);
    expect(turns.due()).toBe(true);
  });

  it('is never due while the clock stands still', () => {
    const turns = turnsOf({ now: () => 5, pause: () => Promise.resolve(), budgetMs: 12 });

    expect(turns.due()).toBe(false);
    expect(turns.due()).toBe(false);
  });

  it('is due after every piece of work when a turn has no time at all', () => {
    const turns = turnsOf({ now: () => 5, pause: () => Promise.resolve(), budgetMs: 0 });

    expect(turns.due()).toBe(true);
  });

  it('hands on the failure of a pause that fails', async () => {
    const turns = turnsOf({ now: () => 5, pause: () => Promise.reject(new Error('stopped')), budgetMs: 12 });

    await expect(turns.rest()).rejects.toThrow('stopped');
  });
});
