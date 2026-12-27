/** The most a file made to hold the panel up may take. The slow patterns behind these tests took from ten seconds to minutes. */
export const QUICK_MS = 5_000;

/**
 * Milliseconds of processor time the work takes. Not the clock's: a computer
 * that is busy with other tests must not fail one that asks for quick work.
 */
export function processorMillis(work: () => unknown): number {
  const before = process.cpuUsage();
  work();
  return process.cpuUsage(before).user / 1000;
}
