/** CSV writing and reading for the sample files (RFC 4180 quoting; no line breaks inside fields). */

export function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvLine = (cells: (string | number)[]) => cells.map(csvCell).join(",");

export function csvFile(header: string[], rows: (string | number)[][]): string {
  return [csvLine(header), ...rows.map(csvLine)].join("\n") + "\n";
}

/** Split one CSV line (comma separated, double quotes). */
export function splitCsvLine(line: string, separator = ","): string[] {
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

/** Rows as objects keyed by the header (lower case, trimmed), with their line number in the file. */
export function readCsv(text: string): { header: string[]; rows: { line: number; values: Record<string, string> }[] } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const header = splitCsvLine(lines[0] ?? "").map((h) => h.trim().toLowerCase());
  const rows: { line: number; values: Record<string, string> }[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]!.trim() === "") continue;
    const cells = splitCsvLine(lines[i]!);
    rows.push({ line: i + 1, values: Object.fromEntries(header.map((h, j) => [h, (cells[j] ?? "").trim()])) });
  }
  return { header, rows };
}

/**
 * Cut rows into files of at most `maxBytes` each (UTF-8, header included), only where `boundary`
 * says a new file may start (e.g. a new month), so one receipt never spans two files.
 */
export function splitBySize(header: string, lines: { text: string; boundary: boolean }[], maxBytes: number): { lines: string[]; first: number }[] {
  const parts: { lines: string[]; first: number }[] = [];
  const headerBytes = Buffer.byteLength(header + "\n", "utf8");
  let current: string[] = [];
  let bytes = headerBytes;
  let first = 0;
  // Bytes of each block (rows between two boundaries), so a block is never split.
  let i = 0;
  while (i < lines.length) {
    let j = i + 1;
    while (j < lines.length && !lines[j]!.boundary) j++;
    const block = lines.slice(i, j).map((l) => l.text);
    const blockBytes = block.reduce((n, l) => n + Buffer.byteLength(l + "\n", "utf8"), 0);
    if (headerBytes + blockBytes > maxBytes) throw new Error(`One block of rows is larger than ${maxBytes} bytes: split at a finer boundary`);
    if (current.length && bytes + blockBytes > maxBytes) {
      parts.push({ lines: current, first });
      current = [];
      bytes = headerBytes;
      first = i;
    }
    current.push(...block);
    bytes += blockBytes;
    i = j;
  }
  if (current.length) parts.push({ lines: current, first });
  return parts;
}
