"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useLanguage } from "../language";
import { localeTags, translate } from "../locale";

type Counts = { products: number; receipts: number; lines: number; suppliers: number; items: number; prices: number; orders: number; events: number; rows: number };
const ROW_WORDS = {
  products: "Sample products", receipts: "Sales receipts", suppliers: "Suppliers", items: "Stock items",
  prices: "Prices and quotes", orders: "Orders", events: "Agent log lines about them",
} as const;
export type SwitchState = { removed: Counts } | { error: string } | null;

/**
 * Step 4: switching from the sample data to the shop's own (pic/stockvia-shop-6-connect-data.png, 34; ticket
 * real-shop/18): what goes, counted by the switch itself; one tick and one button.
 */
export function ConnectSwitch({ counts, action }: { counts: Counts; action: (previous: SwitchState, form: FormData) => Promise<SwitchState> }) {
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const n = (value: number) => value.toLocaleString(localeTags[locale]);
  const [state, submit, pending] = useActionState(action, null);
  const [ticked, setTicked] = useState(false);
  if (state && "removed" in state) {
    return (
      <div className="setup-sheet">
        <div className="card setup-result" role="status">
          <span className="strong">{t("Sample data removed ✓")}</span>
          <span className="caption">{t("{rows} rows in all. Your shop now shows only its own data; the “Sample data” label is gone.", { rows: n(state.removed.rows) })}</span>
        </div>
        <Link className="btn primary" href="/owner/setup/connect/sales">{t("Import your sales file ›")}</Link>
      </div>
    );
  }
  const rows = (Object.keys(ROW_WORDS) as (keyof typeof ROW_WORDS)[]).map((key) => [ROW_WORDS[key], counts[key]] as const);
  return (
    <form action={submit} className="setup-sheet">
      <div className="card amber">
        <p className="heading">{t("This removes, in one step")}</p>
        <dl className="setup-rows">
          {rows.map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{n(value)}</dd></div>)}
        </dl>
        <p className="caption ink">{t("Only rows named SMP- and what was made from them ({rows} rows in all). Your sign-in, Staff, phones, upload links and language stay.", { rows: n(counts.rows) })}</p>
      </div>
      <label className="connect-check">
        <input type="checkbox" name="confirm" value="yes" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
        <span>{t("I understand the sample data cannot be brought back")}</span>
      </label>
      {state && "error" in state && <p className="merchant-form-error" role="alert">{t(state.error)}</p>}
      <button type="submit" className="btn primary" disabled={!ticked || pending} aria-busy={pending}>{t(pending ? "Removing…" : "Remove the sample data")}</button>
      <p className="setup-note connect-note">{t("Real and sample data never mix: your own files are refused until this is done, and the sample shop is refused once your data is in.")}</p>
    </form>
  );
}
