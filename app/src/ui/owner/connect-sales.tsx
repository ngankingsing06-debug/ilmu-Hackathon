"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useLanguage } from "../language";
import { localeTags, translate } from "../locale";

/**
 * Step 1 of "Connect your shop's data" (pic/stockvia-shop-6-connect-data.png, 30–32; ticket real-shop/18):
 * the Owner picks the POS export; Stockvia recognises its columns and asks only what it is unsure of (with
 * sample values); the preview says what will be imported, skipped and why, and that the sample data goes
 * first; the import can be undone for 24 hours. The file stays in this page and is sent again at each step.
 */

type Question = { field: "receipt_id" | "sold_at" | "product" | "quantity" | "price" | "dates"; guess: string | null; options: { value: string; samples: string[] }[] };
type Sample = { products: number; receipts: number; lines: number; suppliers: number; items: number; prices: number; orders: number; events: number; rows: number };
type Preview = {
  receipts: number; lines: number; duplicates: number; refunds: number; voids: number; decimalLines: number; tradeReceipts: number;
  newProducts: number; changedReceipts: number; covers: { from: string; to: string } | null;
  skipped: { rows: number; kinds: { kind: string; rows: number; first: { line: number; reason: string } }[] };
  sample: Sample | null;
};
type FileView = {
  guess: { header: string[]; found: Record<string, string>; questions: Question[]; remembered: boolean };
  format: unknown;
  preview: Preview | null;
};
type Imported = Preview & { importId: number | null; undoUntil: string | null; switched: Sample | null };

export interface ConnectSalesActions {
  read(form: FormData): Promise<{ file: FileView } | { error: string }>;
  importFile(form: FormData): Promise<{ imported: Imported } | { error: string }>;
  undo(id: number): Promise<{ undone: true } | { error: string }>;
}

const ASK_WORDS: Record<Question["field"], string> = {
  receipt_id: "Which column is the receipt number?",
  sold_at: "Which column is the date and time of the sale?",
  product: "Which column is the product?",
  quantity: "Which column is the quantity?",
  price: "Which column is the price?",
  dates: "How are dates written?",
};
const HINT_WORDS: Record<Question["field"], string> = {
  receipt_id: "Lines of one receipt share it.",
  sold_at: "Like 02/11/2026 14:05.",
  product: "The name the POS sells it under.",
  quantity: "How many, or how much by weight.",
  price: "Price of one item, or the total of the line.",
  dates: "Pick how the first sample reads.",
};
const FOUND_WORDS: Record<string, string> = {
  receipt_id: "Receipt number", sold_at: "Date and time", time: "Time", product: "Product", quantity: "Quantity",
  unit_price: "Price of one", line_total: "Total of the line", customer_type: "Trade customer", refund_of: "Refunded receipt", note: "Receipt note",
};
const SKIP_WORDS: Record<string, string> = {
  total_line: "Total lines (no product)",
  no_receipt: "No receipt number",
  held_with_receipt: "Held with a row that cannot be read",
  quantity: "Quantity that is not a number",
  price: "Price that is not a price",
  date: "Not a date and time",
  other: "Other rows",
};

export function ConnectSales({ actions }: { actions: ConnectSalesActions }) {
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const n = (value: number) => value.toLocaleString(localeTags[locale]);
  const day = (iso: string) => new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const when = (iso: string) => new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }).format(new Date(iso));
  const fileRef = useRef<File | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<FileView | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [imported, setImported] = useState<Imported | null>(null);
  const [undone, setUndone] = useState(false);

  const form = (extra: Record<string, string> = {}) => {
    const data = new FormData();
    if (fileRef.current) data.set("file", fileRef.current);
    data.set("answers", JSON.stringify(extra.answers === undefined ? answers : JSON.parse(extra.answers)));
    for (const [k, v] of Object.entries(extra)) if (k !== "answers") data.set(k, v);
    return data;
  };
  async function step<T>(run: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      return await run();
    } catch {
      setError("Could not reach the shop's server. Try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function pick(file: File | undefined) {
    if (!file) return;
    fileRef.current = file;
    setName(file.name);
    setView(null);
    setImported(null);
    setUndone(false);
    setConfirm(false);
    const result = await step(() => actions.read(form({ answers: "{}" })));
    if (!result) return;
    if ("error" in result) return setError(result.error);
    setView(result.file);
    setAnswers(Object.fromEntries(result.file.guess.questions.filter((q) => q.guess).map((q) => [q.field, q.guess!])));
  }
  async function answer() {
    const result = await step(() => actions.read(form()));
    if (!result) return;
    if ("error" in result) return setError(result.error);
    setView(result.file);
  }
  async function save() {
    const result = await step(() => actions.importFile(form({ switch: confirm ? "yes" : "no" })));
    if (!result) return;
    if ("error" in result) return setError(result.error);
    setImported(result.imported);
  }
  async function undo() {
    if (!imported?.importId) return;
    const result = await step(() => actions.undo(imported.importId!));
    if (!result) return;
    if ("error" in result) return setError(result.error);
    setUndone(true);
  }

  const preview = view?.preview ?? null;
  const questions = view?.guess.questions ?? [];
  const asking = view !== null && preview === null && questions.length > 0;
  const sample = preview?.sample ?? null;

  const picker = (
    <label className="upload-drop" aria-disabled={busy}>
      <span className="strong">{t(busy && !view ? "Reading…" : name ? "Pick another file" : "Pick the POS sales export")}</span>
      <span className="caption">{name ?? t("CSV, up to 4 MB · nothing is saved until you import")}</span>
      <input type="file" accept=".csv,text/csv,.xlsx,.xls" className="visually-hidden" disabled={busy}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void pick(f); }} />
    </label>
  );

  if (imported) {
    return (
      <div className="connect">
        <h2 className="title">{t(undone ? "Import undone" : "Imported ✓")}</h2>
        <div className="card setup-result" role="status">
          <span className="strong">
            {t("{lines} lines · {receipts} receipts", { lines: n(imported.lines), receipts: n(imported.receipts) })}
            {imported.covers ? ` · ${t("sales up to {day}", { day: day(imported.covers.to) })}` : ""}
          </span>
          <span className="caption">
            {[
              imported.refunds > 0 ? t("{count} refund lines posted as returns.", { count: n(imported.refunds) }) : "",
              imported.newProducts > 0 ? t("{count} products added to the list.", { count: n(imported.newProducts) }) : "",
              imported.skipped.rows > 0 ? t("{count} rows skipped.", { count: n(imported.skipped.rows) }) : "",
            ].filter(Boolean).join(" ")}
          </span>
        </div>
        {undone ? (
          <>
            <p className="caption" role="status">{t("Its receipts, lines and the products it added are gone. Pick the file again to import it again.")}</p>
            {picker}
          </>
        ) : imported.importId !== null && imported.undoUntil ? (
          <>
            <button type="button" className="btn sm" onClick={undo} disabled={busy} aria-busy={busy}>{t("Undo this import")}</button>
            <p className="caption connect-center">{t("Until {when}.", { when: when(imported.undoUntil) })}{imported.switched ? ` ${t("The sample data stays removed.")}` : ""}</p>
          </>
        ) : null}
        {imported.switched && (
          <p className="setup-note connect-note">
            {t("Sample data removed ✓ · {products} products, {receipts} receipts, {suppliers} Suppliers, {prices} prices. The “Sample data” label is gone.", {
              products: n(imported.switched.products), receipts: n(imported.switched.receipts), suppliers: n(imported.switched.suppliers), prices: n(imported.switched.prices),
            })}
          </p>
        )}
        {error && <p className="merchant-form-error" role="alert">{t(error)}</p>}
        <h2 className="heading">{t("Next")}</h2>
        <Link className="card white connect-step" href="/owner/setup/connect/items">
          <span className="connect-num">2</span>
          <span className="strong">{t("Items you reorder and today's count")}</span>
          <span aria-hidden="true">›</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="connect">
      {picker}
      {error && <p className="merchant-form-error" role="alert">{t(error)}</p>}

      {view && (
        <div className="card white">
          <p className="strong connect-file">{name} <span className="caption">{view.guess.remembered ? t("Columns as last time ✓") : ""}</span></p>
          <dl className="setup-rows">
            {Object.entries(FOUND_WORDS).filter(([key]) => view.guess.found[key]).map(([key, label]) => (
              <div key={key}><dt>{t(label)}</dt><dd>✓ {view.guess.found[key]}</dd></div>
            ))}
          </dl>
        </div>
      )}

      {asking && (
        <>
          {questions.map((q) => (
            <fieldset key={q.field} className="card white connect-question">
              <legend className="strong">{t(ASK_WORDS[q.field])}</legend>
              <p className="caption">{t(HINT_WORDS[q.field])}</p>
              {q.options.map((o) => {
                const [kind, header] = q.field === "price" ? o.value.split(/:(.*)/s) : [null, o.value];
                const label = q.field === "dates" ? t(o.value === "dmy" ? "Day first: 02/11 is 2 November" : "Month first: 02/11 is 11 February")
                  : kind ? `${header} · ${t(kind === "unit_price" ? "price of one" : "total of the line")}` : o.value;
                return (
                  <label key={o.value} className={`connect-option${answers[q.field] === o.value ? " on" : ""}`}>
                    <input type="radio" name={q.field} value={o.value} checked={answers[q.field] === o.value}
                      onChange={() => setAnswers((a) => ({ ...a, [q.field]: o.value }))} />
                    <span>
                      <span className="strong">{label}</span>
                      <span className="caption">{o.samples.length ? o.samples.join(" · ") : t("(empty)")}</span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          ))}
          <button type="button" className="btn primary" onClick={answer} disabled={busy || questions.some((q) => !answers[q.field])} aria-busy={busy}>
            {t(busy ? "Reading…" : "Use these columns")}
          </button>
          <p className="caption">{t("Stockvia remembers this for your next file and for the POS computer's upload link.")}</p>
        </>
      )}

      {preview && (
        <>
          <h2 className="heading">{t("Before anything is saved")}</h2>
          <div className="card white">
            <p className="strong">{t("Will be imported")}</p>
            <dl className="setup-rows">
              <div><dt>{t("Receipts")}</dt><dd>{n(preview.receipts)}</dd></div>
              <div><dt>{t("Lines")}</dt><dd>{n(preview.lines)}</dd></div>
              {preview.covers && <div><dt>{t("Sales from – to")}</dt><dd>{day(preview.covers.from)} – {day(preview.covers.to)}</dd></div>}
              <div><dt>{t("New products for the list")}</dt><dd>{n(preview.newProducts)}</dd></div>
              <div><dt>{t("Refund lines")}</dt><dd>{n(preview.refunds)}</dd></div>
              <div><dt>{t("Already imported")}</dt><dd>{n(preview.duplicates)}</dd></div>
            </dl>
            {preview.changedReceipts > 0 && <p className="caption">{t("{count} receipts changed in the POS since they were imported: the first import is kept.", { count: n(preview.changedReceipts) })}</p>}
          </div>
          <div className="card white">
            <dl className="setup-rows">
              <div><dt className="strong">{t("Skipped")}</dt><dd>{t("{count} rows", { count: n(preview.skipped.rows) })}</dd></div>
              {preview.skipped.kinds.map((k) => <div key={k.kind}><dt className="caption">{t(SKIP_WORDS[k.kind] ?? "Other rows")}</dt><dd>{n(k.rows)}</dd></div>)}
            </dl>
            {preview.skipped.kinds[0] && <p className="caption">{t("Line {line}: {reason}", { line: n(preview.skipped.kinds[0].first.line), reason: preview.skipped.kinds[0].first.reason })}</p>}
            {preview.skipped.rows === 0 && <p className="caption">{t("Every row can be read.")}</p>}
          </div>
          {sample && (
            <div className="card amber connect-switch">
              <p className="heading">{t("The sample data goes first")}</p>
              <p className="body-text">{t("{products} sample products, {receipts} receipts, {suppliers} Suppliers and {prices} prices are removed, then your file is imported. Nothing of yours is touched.", {
                products: n(sample.products), receipts: n(sample.receipts), suppliers: n(sample.suppliers), prices: n(sample.prices),
              })}</p>
              <label className="connect-check">
                <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                <span>{t("Remove the sample data and import my file")}</span>
              </label>
            </div>
          )}
          <button type="button" className="btn primary" onClick={save} disabled={busy || preview.lines === 0 || (sample !== null && !confirm)} aria-busy={busy}>
            {t(busy ? "Importing…" : "Import {lines} lines", { lines: n(preview.lines) })}
          </button>
          <p className="caption connect-center">{t("Undo works for 24 hours.")}</p>
        </>
      )}
    </div>
  );
}
