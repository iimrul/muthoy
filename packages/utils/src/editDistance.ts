/** Edit distance: one implementation for every fuzzy name comparison. */
export function levenshteinDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const matrix: number[][] = [];
  for (let i = 0; i < rows; i += 1) {
    matrix.push(new Array<number>(cols).fill(0));
    matrix[i]![0] = i;
  }
  for (let j = 0; j < cols; j += 1) matrix[0]![j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i]![j] = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost,
      );
    }
  }
  return matrix[rows - 1]![cols - 1]!;
}

/**
 * Whether `most` changed letters or fewer turn one text into the other: the
 * same answer as levenshteinDistance(a, b) <= most. Only the places a match
 * that close can go through are looked at, so two long texts cost little.
 */
export function isWithinEdits(a: string, b: string, most: number): boolean {
  const far = most + 1;
  // cell k of row i is the distance between the first i letters of a and the first i + k - most of b.
  let row = Array.from({ length: 2 * most + 1 }, (_, k) => (k < most ? far : k - most));
  for (let i = 1; i <= a.length; i += 1) {
    const next: number[] = [];
    for (let k = 0; k < row.length; k += 1) {
      const j = i + k - most;
      if (j < 0 || j > b.length) next.push(far);
      else if (j === 0) next.push(i);
      else {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        next.push(Math.min((row[k + 1] ?? far) + 1, (next[k - 1] ?? far) + 1, row[k]! + cost));
      }
    }
    if (Math.min(...next) > most) return false;
    row = next;
  }
  return (row[b.length - a.length + most] ?? far) <= most;
}
