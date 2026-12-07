"use client";

import { useActionState, useRef, useState } from "react";
import { Icon, type IconName } from "../icons";
import { useLanguage } from "../language";
import { translate } from "../locale";

type Values = Record<string, string | number>;
export type LinkResult = { token: string } | { error: string } | null;
export type Check = {
  receiptLines: boolean; decimals: boolean; refunds: boolean; tradeColumn: boolean; memberNumber: boolean; noteField: boolean;
  stockCounts: "column" | "snapshot" | null; productsInPos: number; managed: number; weeksOfHistory: number;
  covers: { from: string; to: string } | null;
  preview: { lines: number; receipts: number; duplicates: number; refunds: number; voids: number; decimalLines: number; tradeReceipts: number; newProducts: string[]; skipped: { line: number; reason: string }[] };
};
export type CheckResult = { check: Check } | { error: string } | null;
export type SheetResult = { done: string; values: Record<string, number> } | { error: string } | null;
export type ChatPrice = { at: string; line: number | null; messageId: number | null; words: string; item: string | null; statedPrice: number; per: string; unitPrice: number | null; status: string; holdReason: string | null; tier?: string | null };
export type ChatResult = { reading: { supplier: string; you: string; messages: number; prices: number; matched: number; held: number; baselines: number; readings: ChatPrice[] } } | { error: string } | null;

function useT() {
  const locale = useLanguage();
  return (text: string, values?: Values) => translate(locale, text, values);
}

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="setup-rows">
      {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

/** Manage · Setup: a new upload-only link for the POS computer, shown once (only its hash is kept). */
export function UploadLinkForm({ make }: { make: (previous: LinkResult, form: FormData) => Promise<LinkResult> }) {
  const [made, submit, pending] = useActionState(make, null);
  const [copied, setCopied] = useState(false);
  const t = useT();
  if (made && "token" in made) {
    const link = `${window.location.origin}/upload#${made.token}`;
    return (
      <div className="card white setup-sheet">
        <p className="enrol-link" aria-label={t("The POS computer's link")}>{link}</p>
        <button type="button" className="btn primary sm" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => undefined)}>
          {t(copied ? "Link copied" : "Copy link")}
        </button>
        <p className="caption">{t("Open it on the POS computer and bookmark it. It is shown only now; it can only send sales files.")}</p>
      </div>
    );
  }
  return (
    <form action={submit} className="setup-sheet">
      <label className="caption" htmlFor="link-label">{t("Which device")}</label>
      <input id="link-label" className="field" name="label" defaultValue={t("POS computer")} maxLength={60} />
      {made && "error" in made && <p className="merchant-form-error" role="alert">{t(made.error)}</p>}
      <button type="submit" className="btn primary sm" disabled={pending} aria-busy={pending}>{t(pending ? "Making the link…" : "Make the upload-only link")}</button>
    </form>
  );
}

/** Screen 20: what the POS export allows, read from one export (nothing is imported). */
export function SetupCheckForm({ check }: { check: (previous: CheckResult, form: FormData) => Promise<CheckResult> }) {
  const [result, submit, pending] = useActionState(check, null);
  const t = useT();
  const yes = (on: boolean) => (on ? "✓" : "✗");
  const c = result && "check" in result ? result.check : null;
  return (
    <div className="setup-sheet">
      <form action={submit} className="setup-sheet">
        <label className="upload-drop" aria-disabled={pending}>
          <span className="strong">{t(pending ? "Reading…" : "Pick a POS export to check")}</span>
          <span className="caption">{t("CSV, up to 4 MB · nothing is imported")}</span>
          <input type="file" name="file" accept=".csv,text/csv" className="visually-hidden" onChange={(e) => e.currentTarget.form?.requestSubmit()} />
        </label>
      </form>
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
      {c && (
        <>
          <div className="card white">
            <Rows rows={[
              [t("One row per receipt line"), yes(c.receiptLines)],
              [t("Decimal quantities (by weight)"), yes(c.decimals)],
              [t("Refund and void lines"), yes(c.refunds)],
              [t("Trade customers marked"), c.tradeColumn ? "✓" : t("✗ more than 15 lines = trade")],
              [t("Stock counts"), c.stockCounts === "column" ? "✓" : c.stockCounts === "snapshot" ? t("✓ snapshot") : "✗"],
              [t("Member number"), yes(c.memberNumber)],
              [t("Note field for online orders"), yes(c.noteField)],
            ]} />
            {!c.memberNumber && <p className="caption">{t("No “came back for” patterns; receipts only.")}</p>}
            {!c.receiptLines && <p className="caption">{t("Basket mining needs one row per receipt line; reorder and quotes still work.")}</p>}
          </div>
          <div className="card white">
            <Rows rows={[
              [t("Products in the POS"), String(c.productsInPos)],
              [t("Managed for reorder"), String(c.managed)],
              [t("Weeks of history"), String(c.weeksOfHistory)],
              [t("Lines it would import"), String(c.preview.lines)],
              [t("Rows it cannot read"), String(c.preview.skipped.length)],
            ]} />
            {c.preview.skipped.slice(0, 3).map((s) => <p key={s.line} className="caption">{t("Line {line}: {reason}", { line: s.line, reason: s.reason })}</p>)}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * One setup sheet (pic/setup-sheets/01, the user's design, 2026-12-07): what it is in plain words, its template,
 * what each column means, a drop zone for the CSV file, the day when it needs one, and Read sheet.
 */
const SHEETS = {
  suppliers: {
    icon: "users", title: "Suppliers",
    about: "Who you buy from: their name, phone number, how many days they take to deliver, and how often you order.",
    day: null,
    columns: [
      ["supplier", "The Supplier's name"],
      ["whatsapp", "Their phone number, like 60123456789"],
      ["telegram", "Their Telegram username, like @kedaiborong (leave empty if none)"],
      ["lead_days", "Days from your order to delivery"],
      ["order_cycle_days", "How often you order, in days (7 = once a week)"],
      ["delivers", "yes if they deliver to you, no if you collect"],
    ],
  },
  items: {
    icon: "cube", title: "Items you reorder",
    about: "Each item you buy in: who sells it, and how many come in one pack.",
    day: "Track stock from",
    columns: [
      ["product", "The item's name, exactly as on your POS"],
      ["unit", "kg, l or pcs"],
      ["pack_size", "The smallest amount you buy at once, in that unit"],
      ["supplier", "Who you buy it from (the name on the Suppliers sheet)"],
      ["supplier_names", "What the Supplier calls it in chats; put | between several"],
      ["supplier_code", "Their code for it (can be empty)"],
      ["units_per_pack", "How many come in one pack of theirs"],
      ["pack_label", "What the pack is, like carton 12 × 1 kg"],
      ["contract", "yes if you have a fixed price with them"],
      ["needs_expiry", "yes if it has an expiry date"],
      ["shelf_days", "How many days it keeps (can be empty)"],
      ["safety_stock", "How many to always keep spare (can be empty)"],
    ],
  },
  stock: {
    icon: "clipboard", title: "Today's count",
    about: "How many of each item are on your shelf now, and the expiry date if it has one.",
    day: "Day you counted",
    columns: [
      ["product", "The item's name, as on the items sheet"],
      ["quantity", "How many are on the shelf"],
      ["expiry", "The expiry date, like 2027-04-19 (can be empty)"],
    ],
  },
} as const satisfies Record<string, { icon: IconName; title: string; about: string; day: string | null; columns: readonly (readonly [string, string])[] }>;

export function SheetForm({ kind, day, action, template = true }: {
  kind: "suppliers" | "items" | "stock"; day: string | null; template?: boolean;
  action: (previous: SheetResult, form: FormData) => Promise<SheetResult>;
}) {
  const [result, submit, pending] = useActionState(action, null);
  const [file, setFile] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const t = useT();
  const sheet = SHEETS[kind];
  return (
    <form action={submit} className={`card white sheet-card sheet-${kind}`}>
      <input type="hidden" name="kind" value={kind} />
      <div className="sheet-about">
        <span className="sheet-icon" aria-hidden="true"><Icon name={sheet.icon} size={30} stroke={1.8} /></span>
        <div className="sheet-words">
          <h3 className="sheet-title">{t(sheet.title)}</h3>
          <p className="caption">{t(sheet.about)}</p>
          {template && <a className="sheet-template" href={`/owner/setup/connect/template/${kind}`} download>{t("Download the template")} ↓</a>}
        </div>
      </div>
      <div className="sheet-inputs">
        <label
          className={`sheet-drop${over ? " over" : ""}${file ? " has-file" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault(); setOver(false);
            const dropped = e.dataTransfer.files;
            if (input.current && dropped.length > 0) { input.current.files = dropped; setFile(dropped[0]!.name); }
          }}
        >
          <span className="sheet-drop-line">
            <Icon name={file ? "check" : "upload"} size={26} stroke={1.8} />
            {file ? <span>{file}</span> : <span className="sheet-drag">{t("Drag the file here, or")}</span>}
            <span className="btn sm sheet-choose">{t(file ? "Choose another" : "Choose file")}</span>
          </span>
          <span className="caption">{t("CSV file (.csv), up to 4 MB")}</span>
          <input ref={input} type="file" name="file" accept=".csv,text/csv" className="visually-hidden" required
            onChange={(e) => setFile(e.currentTarget.files?.[0]?.name ?? null)} />
        </label>
        {day !== null && sheet.day !== null && (
          <label className="sheet-date">
            <span className="caption strong">{t(sheet.day)}</span>
            <span className="sheet-date-field">
              <Icon name="calendar" size={18} />
              <input type="date" name="day" className="field" defaultValue={day} required />
            </span>
          </label>
        )}
      </div>
      <button type="submit" className="btn primary sheet-read" disabled={pending} aria-busy={pending}>
        <Icon name="file" size={20} /> {t(pending ? "Reading…" : "Read sheet")}
      </button>
      {result && "error" in result && <p className="merchant-form-error sheet-wide" role="alert">{t(result.error)}</p>}
      {result && "done" in result && <p className="caption sheet-wide sheet-done" role="status">✓ {t(result.done, result.values)}</p>}
      <details className="sheet-wide sheet-columns">
        <summary>{t("What goes in each column?")}</summary>
        <dl>
          {sheet.columns.map(([column, meaning]) => <div key={column}><dt><code>{column}</code></dt><dd>{t(meaning)}</dd></div>)}
        </dl>
      </details>
    </form>
  );
}

/** Screen 21: one Supplier's chat export read into prices; the file is not kept. */
export function ChatImportForm({ suppliers, action }: { suppliers: { id: number; name: string; items: number }[]; action: (previous: ChatResult, form: FormData) => Promise<ChatResult> }) {
  const [result, submit, pending] = useActionState(action, null);
  const t = useT();
  const r = result && "reading" in result ? result.reading : null;
  const held = r ? r.readings.filter((p) => p.status === "held") : [];
  const reasons = [...new Set(held.map((p) => p.holdReason ?? ""))];
  return (
    <div className="setup-sheet">
      <form action={submit} className="setup-sheet">
        <label className="caption" htmlFor="chat-supplier">{t("Supplier")}</label>
        <select id="chat-supplier" name="supplier" className="field" required defaultValue="">
          <option value="" disabled>{t("Pick a Supplier")}</option>
          {suppliers.map((s) => <option key={s.id} value={s.id} disabled={s.items === 0}>{s.name}{s.items === 0 ? ` · ${t("no items yet")}` : ""}</option>)}
        </select>
        <label className="upload-drop" aria-disabled={pending}>
          <span className="strong">{t(pending ? "Reading…" : "WhatsApp → Export chat → without media")}</span>
          <span className="caption">{t("Share the .zip or .txt here (Telegram: result.json)")}</span>
          <input type="file" name="file" accept=".zip,.txt,.json,text/plain,application/zip,application/json" className="visually-hidden" required
            onChange={(e) => { if (e.currentTarget.form?.querySelector("select")?.value) e.currentTarget.form.requestSubmit(); }} />
        </label>
        <label className="caption" htmlFor="chat-you">{t("Your name in that chat (if Stockvia guesses wrong)")}</label>
        <input id="chat-you" name="you" className="field" maxLength={80} />
        <button type="submit" className="btn primary sm" disabled={pending} aria-busy={pending}>{t(pending ? "Reading…" : "Read the chat")}</button>
      </form>
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
      {r && (
        <>
          <div className="card setup-result" role="status">
            <b>{r.supplier}</b>
            <Rows rows={[
              [t("Messages read"), String(r.messages)],
              [t("Prices found"), String(r.prices)],
              [t("Matched to your items"), String(r.matched)],
              [t("Held for you"), String(r.held)],
              [t("New baselines"), String(r.baselines)],
            ]} />
            {reasons.length > 0 && <p className="caption">{reasons.map((x) => t(x)).join(" · ")}</p>}
            <p className="caption">{t("Read as you: {name}", { name: r.you })}</p>
          </div>
          <ul className="card white list">
            {r.readings.map((p, i) => (
              <li key={i} className="row-item">
                <div className="row-main">
                  <span className="row-name">{p.item ?? t("No item")}</span>
                  <b className="num">RM {p.unitPrice !== null ? p.unitPrice.toFixed(2) : p.statedPrice.toFixed(2)}</b>
                </div>
                <p className="price-words">
                  {p.status === "held" ? `${t("Held")}: ${t(p.holdReason ?? "")} · ` : p.status === "superseded" ? `${t("Corrected later")} · ` : ""}
                  {p.tier ? `${t("Only for {tier}: history, not the baseline", { tier: p.tier })} · ` : ""}
                  {p.line !== null ? t("line {line}", { line: p.line }) : t("message {id}", { id: p.messageId ?? 0 })}: “{p.words}”
                </p>
              </li>
            ))}
          </ul>
          <p className="setup-note">{t("The file was deleted after reading ✓. Only prices and the words they came from are kept.")}</p>
        </>
      )}
    </div>
  );
}
