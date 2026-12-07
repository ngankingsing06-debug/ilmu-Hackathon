"use client";

import { useActionState, useState } from "react";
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

/** One setup sheet (Suppliers, items with their Supplier packs, opening count). */
export function SheetForm({ kind, title, help, day, action }: {
  kind: "suppliers" | "items" | "stock"; title: string; help: string; day: string | null;
  action: (previous: SheetResult, form: FormData) => Promise<SheetResult>;
}) {
  const [result, submit, pending] = useActionState(action, null);
  const t = useT();
  return (
    <form action={submit} className="card white setup-sheet">
      <input type="hidden" name="kind" value={kind} />
      <b>{t(title)}</b>
      <p className="caption">{t(help)}</p>
      <input type="file" name="file" accept=".csv,text/csv" className="field" required />
      {day !== null && (
        <label className="caption">{t(kind === "stock" ? "Counted on" : "Stock counting starts on")}{" "}
          <input type="date" name="day" className="field" defaultValue={day} required />
        </label>
      )}
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
      {result && "done" in result && <p className="caption" role="status">✓ {t(result.done, result.values)}</p>}
      <button type="submit" className="btn sm" disabled={pending} aria-busy={pending}>{t(pending ? "Reading…" : "Read the sheet")}</button>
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
