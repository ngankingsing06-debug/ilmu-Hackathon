/** One data row of a CSV file, with its line number in the file (the header is line 1). */
export interface CsvRow {
  line: number;
  values: Record<string, string>;
}

/**
 * Minimal CSV reader: comma or semicolon separated (whichever the header uses more; many
 * Malaysian Excel exports use semicolons), double quotes around fields that contain the
 * separator, first row is the header.
 */
export function parseCsv(text: string): { header: string[]; rows: CsvRow[] } {
  const lines = text
    .split(/\r?\n/)
    .map((raw, i) => ({ line: i + 1, raw }))
    .filter((l) => l.raw.trim() !== "");
  const first = lines.shift();
  if (!first) return { header: [], rows: [] };
  const separator = (first.raw.match(/;/g)?.length ?? 0) > (first.raw.match(/,/g)?.length ?? 0) ? ";" : ",";
  const header = splitLine(first.raw, separator).map((h) => h.trim().toLowerCase());
  return {
    header,
    rows: lines.map(({ line, raw }) => {
      const cells = splitLine(raw, separator);
      return { line, values: Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? "").trim()])) };
    }),
  };
}

/** The header row as the file writes it (case kept): what the Owner sees when asked which column is which. */
export function csvHeader(text: string): string[] {
  const first = text.split(/\r?\n/).find((l) => l.trim() !== "");
  if (!first) return [];
  const separator = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  return splitLine(first, separator).map((h) => h.trim());
}

function splitLine(line: string, separator: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  cells.push(cell);
  return cells;
}
