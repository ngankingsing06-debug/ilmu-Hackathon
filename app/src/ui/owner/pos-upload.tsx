"use client";

import { Text, useLanguage } from "../language";
import { explain, translate } from "../locale";
import { inventoryChanged } from "../alert-copy";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "../icons";
import type { PosColumn, PosFormat, PosImport, Result } from "./types";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What the last import did, in words: imported, already in, changed since, skipped rows, products not on the list. */
function ImportResult({ last }: { last: PosImport }) {
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, number | string>) => translate(locale, key, values);
  const { receipts, lines, duplicates, changedReceipts, skipped, unknownProducts } = last;
  const changed = changedReceipts ?? [];
  return (
    <div className="pos-result" role="status" aria-label={t("Last POS upload")}>
      <p className="body-text">
        {receipts === 0 ? (
          duplicates === 0 ? t("Nothing new in the last file.") :
            t(duplicates === 1 ? "Nothing new in the last file: {count} receipt was already in." : "Nothing new in the last file: {count} receipts were already in.", { count: duplicates })
        ) : (
          <>
            <b className="ink">{t(receipts === 1 ? "{count} receipt imported ({lines})" : "{count} receipts imported ({lines})", { count: receipts, lines: t(lines === 1 ? "{count} line" : "{count} lines", { count: lines }) })}</b>
            {duplicates > 0 ? " · " + t("{count} already in", { count: duplicates }) : ""}
          </>
        )}
      </p>
      {changed.length > 0 && (
        <p className="caption ink">
          <b>
            {changed.length} receipt{changed.length === 1 ? "" : "s"} changed in the POS since {changed.length === 1 ? "it was" : "they were"} imported
          </b>{" "}
          ({changed.slice(0, 5).join(", ")}
          {changed.length > 5 ? ` and ${changed.length - 5} more` : ""}). The first import is kept: if the POS is right, check those sales by hand.
        </p>
      )}
      {skipped.length > 0 && (
        <p className="caption">
          {plural(skipped.length, "row")} skipped:{" "}
          {skipped
            .slice(0, 3)
            .map((s) => `line ${s.line}, ${s.reason}`)
            .join("; ")}
          {skipped.length > 3 ? ` and ${skipped.length - 3} more` : ""}
        </p>
      )}
      {unknownProducts.length > 0 && <p className="caption">Not on the product list, so not counted: {unknownProducts.join(", ")}.</p>}
    </div>
  );
}

/** The header row and first data row of a CSV, split the way the import splits it (comma or semicolon, quotes). */
function peek(csv: string): { headers: string[]; first: string[] } {
  const rows = csv.split(/\r?\n/).filter((l) => l.trim() !== "");
  const head = rows[0] ?? "";
  const sep = (head.match(/;/g)?.length ?? 0) > (head.match(/,/g)?.length ?? 0) ? ";" : ",";
  const split = (line: string) => {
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
      else if (ch === sep) {
        cells.push(cell.trim());
        cell = "";
      } else cell += ch;
    }
    cells.push(cell.trim());
    return cells;
  };
  return { headers: split(head).filter((h) => h !== ""), first: rows[1] ? split(rows[1]) : [] };
}

/** What the Owner picks a column for. `amount` becomes unit_price or line_total. */
const FIELDS = [
  { key: "sold_at", label: "Date", required: true, guess: /date|tarikh|day|hari/i },
  { key: "time", label: "Time", required: false, guess: /time|masa|jam|waktu/i },
  { key: "receipt_id", label: "Receipt no.", required: true, guess: /receipt|resit|bill|invoice|no\b|order/i },
  { key: "product", label: "Product", required: true, guess: /product|item|barang|produk|name|nama/i },
  { key: "quantity", label: "Quantity", required: true, guess: /qty|quantity|kuantiti|bil|count/i },
  { key: "amount", label: "Amount (RM)", required: true, guess: /amount|jumlah|total|price|harga|rm/i },
] as const;
type Field = (typeof FIELDS)[number]["key"];

/** The Owner's earlier picks, or a guess from the header names. */
function startingPicks(headers: string[], saved: PosFormat | null): { picks: Record<Field, string>; amountIs: "unit_price" | "line_total"; dates: "iso" | "dmy" } {
  const has = (h: string | undefined) => (h && headers.some((x) => x.toLowerCase() === h.toLowerCase()) ? headers.find((x) => x.toLowerCase() === h.toLowerCase())! : "");
  const picks = {} as Record<Field, string>;
  const taken = new Set<string>();
  for (const f of FIELDS) {
    const fromSaved = saved
      ? f.key === "amount"
        ? has(saved.columns.line_total ?? saved.columns.unit_price)
        : has(saved.columns[f.key as PosColumn])
      : "";
    const guessed = headers.find((h) => !taken.has(h) && f.guess.test(h)) ?? "";
    picks[f.key] = fromSaved || guessed;
    if (picks[f.key]) taken.add(picks[f.key]);
  }
  const amountIs = saved?.columns.unit_price ? "unit_price" : /price|harga|unit/i.test(picks.amount) ? "unit_price" : "line_total";
  return { picks, amountIs, dates: saved?.dates ?? "dmy" };
}

/** "Which column is which" (handoff 11): for a POS that writes its own column names and dates. */
function ColumnPicker({
  csv,
  saved,
  busy,
  onImport,
  onCancel,
}: {
  csv: string;
  saved: PosFormat | null;
  busy: boolean;
  onImport: (format: PosFormat) => void;
  onCancel: () => void;
}) {
  const { headers, first } = peek(csv);
  const start = startingPicks(headers, saved);
  const [picks, setPicks] = useState(start.picks);
  const [amountIs, setAmountIs] = useState(start.amountIs);
  const [dates, setDates] = useState(start.dates);
  const example = (h: string) => {
    const v = first[headers.indexOf(h)];
    return v ? `e.g. ${v.length > 24 ? `${v.slice(0, 24)}…` : v}` : "";
  };
  const ready = FIELDS.every((f) => !f.required || picks[f.key]);

  return (
    <form
      className="pos-columns"
      aria-label="Which column is which"
      onSubmit={(e) => {
        e.preventDefault();
        const columns: PosFormat["columns"] = { [amountIs]: picks.amount };
        for (const f of FIELDS) if (f.key !== "amount" && picks[f.key]) columns[f.key as PosColumn] = picks[f.key];
        onImport({ columns, dates });
      }}
    >
      <p className="body-text">
        <b className="ink"><Text>{"Which column is which?"}</Text></b>
      </p>
      {FIELDS.map((f) => (
        <label key={f.key}>
          <span className="caption">
            <b className="ink"><Text>{f.label}</Text></b>
            {!f.required && <> · <Text>if the date column has no time</Text></>}
            {picks[f.key] && example(picks[f.key]) ? ` · ${example(picks[f.key])}` : ""}
          </span>
          <select className="field" value={picks[f.key]} onChange={(e) => setPicks((p) => ({ ...p, [f.key]: e.target.value }))} required={f.required}>
            <option value=""><Text>{f.required ? "Pick a column" : "None: the time is in the date column"}</Text></option>
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </label>
      ))}
      <fieldset className="reasons">
        <legend className="caption">
          <b className="ink"><Text>{"The amount is"}</Text></b>
        </legend>
        <div className="chips">
          {(
            [
              ["line_total", "Total of the line"],
              ["unit_price", "Price of one"],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" className="chip-select" aria-pressed={amountIs === value} onClick={() => setAmountIs(value)}>
              <Text>{label}</Text>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="reasons">
        <legend className="caption">
          <b className="ink"><Text>{"Dates look like"}</Text></b>
        </legend>
        <div className="chips">
          {(
            [
              ["dmy", "30/11/2026 (day first)"],
              ["iso", "2026-11-30T09:15"],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" className="chip-select" aria-pressed={dates === value} onClick={() => setDates(value)}>
              <Text>{label}</Text>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="pair">
        <button type="button" className="btn sm" onClick={onCancel}>
          <Text>{"Cancel"}</Text>
        </button>
        <button type="submit" className="btn primary sm" disabled={busy || !ready}>
          <Text>{busy ? "Importing…" : "Import with these columns"}</Text>
        </button>
      </div>
    </form>
  );
}

/**
 * The POS card's upload (interaction-design §0.5, handoffs 10–12): pick the export, see what came in.
 * `last` is the server's record of the last import, so the result stays on screen after the page
 * refreshes, and the file can always be uploaded again. A file in the shop's own column names opens
 * "Which column is which"; the picks are kept for the shop (`format`).
 */
export function PosUpload({
  synced,
  last,
  format,
  forDay,
  importPos,
  importSample,
  demoExtras,
  uploadDetails,
  children,
}: {
  synced: boolean;
  last: PosImport | null;
  /** This shop's saved column picks (null: the app's own columns). */
  format: PosFormat | null;
  /** "Upload that day" from the missing days list: which day the Owner is uploading, in words. */
  forDay: string | null;
  importPos: (csv: string, format?: PosFormat) => Promise<Result<PosImport>>;
  importSample: () => Promise<Result<PosImport>>;
  demoExtras?: React.ReactNode;
  uploadDetails?: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const locale = useLanguage();
  const [error, setError] = useState<string | null>(null);
  /** The file last picked: kept so its columns can be set without picking it again. */
  const [csv, setCsv] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  async function run(work: () => Promise<Result<PosImport>>, file: string | null) {
    setBusy(true);
    setError(null);
    const result = await work().catch(() => ({ ok: false as const, error: "Could not reach the shop's server. Try again." }));
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      // Columns the app does not know: let the Owner say which is which.
      if (file && /missing the columns/.test(result.error)) setPicking(true);
      return;
    }
    setPicking(false);
    // Every row skipped usually means the dates or columns were read wrongly: offer the picker.
    if (file && result.value.receipts === 0 && result.value.skipped.length > 0) setPicking(true);
    window.dispatchEvent(new Event(inventoryChanged));
    router.refresh();
  }

  const order: PosColumn[] = ["receipt_id", "sold_at", "time", "product", "quantity", "unit_price", "line_total"];
  const savedColumns = format ? order.map((c) => format.columns[c]).filter(Boolean) : [];

  return (
    <>
      <section className="dashboard-pos" id="pos" aria-label={translate(locale, "POS import")}>
        {synced && <p className="dashboard-pos-status"><span className="dashboard-status" data-status="synced"><Text>POS synced</Text></span></p>}
        <div className="throw-away dashboard-upload">
          {forDay && (
            <p className="caption ink" role="status">
              <b><Text>{"Uploading"}</Text> {forDay}</b>
            </p>
          )}
          {last && <ImportResult last={last} />}
          {error && (
            <p className="caption red-ink" role="alert">
              {explain(locale, error)}
            </p>
          )}
          {picking && csv ? (
            <ColumnPicker csv={csv} saved={format} busy={busy} onCancel={() => setPicking(false)} onImport={(f) => void run(() => importPos(csv, f), csv)} />
          ) : (
            <>
              <label className="btn sm" aria-disabled={busy}>
                <Icon name="plus" stroke={2.4} />
                <Text>{busy ? "Importing…" : synced || last ? "Upload again" : "Upload POS export (CSV)"}</Text>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="visually-hidden"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = ""; // the same file can be picked again
                    if (!file) return;
                    void (async () => {
                      const text = await file.text();
                      setCsv(text);
                      setPicking(false);
                      await run(() => importPos(text), text);
                    })();
                  }}
                />
              </label>
              {csv && (
                <button type="button" className="btn quiet text-btn" disabled={busy} onClick={() => setPicking(true)}>
                  <Text>{"Set which column is which"}</Text>
                </button>
              )}
              {savedColumns.length > 0 && <p className="caption"><Text values={{ columns: savedColumns.join(", ") }}>{"This shop's columns: {columns}."}</Text></p>}
            </>
          )}
        </div>
        {uploadDetails}
      </section>
      {children}
      {!(picking && csv) && (!synced || demoExtras) && <details className="pos-demo">
        <summary><Text>Demo tools</Text></summary>
        {!synced && <button type="button" className="btn quiet text-btn" disabled={busy} onClick={() => run(importSample, null)}>
          <Text>{"Use the sample shop's export"}</Text>
        </button>}
        {demoExtras}
      </details>}
    </>
  );
}
