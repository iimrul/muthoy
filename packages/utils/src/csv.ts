export const MAX_INVENTORY_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_INVENTORY_CSV_ROWS = 1000;

export interface ParseCsvOptions {
  /**
   * Keep blank lines as empty rows (`[]`) so a caller can number rows the way
   * the spreadsheet shows them. Blank rows never count toward the row limit or
   * the column-width check.
   */
  keepBlankRows?: boolean;
  /**
   * Return rows of differing widths instead of refusing the file, so a caller
   * can name the row an unquoted comma split.
   */
  allowRaggedRows?: boolean;
  /** What divides two cells; a comma unless said otherwise. */
  delimiter?: ',' | ';' | '\t';
}

export function parseCsv(
  text: string,
  maxRows = MAX_INVENTORY_CSV_ROWS,
  options: ParseCsvOptions = {},
): string[][] {
  if (new TextEncoder().encode(text).length > MAX_INVENTORY_CSV_BYTES) throw new Error('CSV exceeds 2 MiB');
  // A LEADING BOM IS NOT PART OF THE FIRST FIELD.
  //
  // Found by round 1B finding 6's regression test, and it was a real defect
  // rather than a test artefact: quoted mode is entered only when the field is
  // still empty, so a BOM sitting in front of an opening quote left the field
  // unquoted and an embedded comma then split it. This panel's own CSV writer
  // emits a BOM, so the panel could not read back a file whose first field was
  // quoted -- and Excel writes that shape too, which is what the inventory
  // import is given.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const delimiter = options.delimiter ?? ',';
  const endRow = (): void => {
    if (row.some((value) => value.length > 0)) rows.push(row);
    else if (options.keepBlankRows) rows.push([]);
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === delimiter) { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field); field = '';
      endRow();
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error('Unclosed quoted CSV field');
  row.push(field);
  endRow();
  const filled = rows.filter((value) => value.length > 0);
  if (Math.max(0, filled.length - 1) > maxRows) throw new Error(`CSV exceeds ${maxRows} data rows`);
  const width = filled[0]?.length ?? 0;
  if (!options.allowRaggedRows && filled.some((value) => value.length !== width)) {
    throw new Error('CSV rows have inconsistent columns');
  }
  return rows;
}
