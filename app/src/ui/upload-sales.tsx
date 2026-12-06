"use client";

import { useEffect, useState } from "react";
import { translate, type Locale } from "./locale";

type Answer =
  | { ok: true; lines: number; newReceipts: number; salesTo: string | null; refunds: number; newProducts: number; skipped: number }
  | { ok: false; reason: string };

const MAX_BYTES = 4_000_000;

/**
 * The POS computer's upload-only page (pic/stockvia-shop-4-purchasing.png, 16). The link's token is after `#`:
 * the browser never sends that part to the server, so this script reads it and sends it in a header. The page
 * can only send a sales file and show how many lines arrived.
 */
export function UploadSales({ locale }: { locale: Locale }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<"checking" | "ready" | "off">("checking");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    const value = window.location.hash.slice(1);
    setToken(value);
    if (!value) {
      setState("off");
      return;
    }
    fetch("/api/upload", { headers: { "x-upload-token": value }, cache: "no-store" })
      .then((r) => setState(r.status === 204 ? "ready" : "off"), () => setState("off"));
  }, []);

  async function send(file: File | undefined) {
    if (!file || !token || busy) return;
    if (file.size > MAX_BYTES) {
      setAnswer({ ok: false, reason: "That file is over 4 MB. Export fewer days at a time." });
      return;
    }
    setBusy(true);
    setAnswer(null);
    try {
      const response = await fetch("/api/upload", { method: "POST", headers: { "x-upload-token": token, "content-type": "text/csv" }, body: await file.text() });
      setAnswer((await response.json()) as Answer);
      if (response.status === 403) setState("off");
    } catch {
      setAnswer({ ok: false, reason: "Could not reach the shop's server. Try again." });
    }
    setBusy(false);
  }

  const day = (iso: string) => new Intl.DateTimeFormat(locale === "zh" ? "zh-Hans" : locale === "ms" ? "ms-MY" : "en-MY", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

  return (
    <div className="upload-shell">
      <h1 className="title">{t("Upload sales")}</h1>
      {state === "off" ? (
        <p className="card amber" role="status">{t("This link does not work any more. Ask the Owner for the new one.")}</p>
      ) : (
        <label
          className={`upload-drop${over ? " over" : ""}`}
          aria-disabled={busy || state !== "ready"}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void send(e.dataTransfer.files[0]); }}
        >
          <span className="strong">{t(busy ? "Sending…" : "Drop the POS export here")}</span>
          <span className="caption">{t("CSV, up to 4 MB · once or twice a week")}</span>
          <span className="btn primary sm">{t("Choose the file")}</span>
          <input type="file" accept=".csv,text/csv" className="visually-hidden" disabled={busy || state !== "ready"}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void send(f); }} />
        </label>
      )}
      {answer?.ok && (
        <div className="card setup-result" role="status">
          <span className="strong">{t("Received ✓")}</span>
          <span>{t("{lines} lines · {receipts} new receipts", { lines: answer.lines, receipts: answer.newReceipts })}{answer.salesTo ? ` · ${t("sales up to {day}", { day: day(answer.salesTo) })}` : ""}</span>
          {(answer.refunds > 0 || answer.newProducts > 0) && (
            <span className="caption">
              {answer.refunds > 0 && t("{count} refund lines posted as returns.", { count: answer.refunds })}{" "}
              {answer.newProducts > 0 && t("{count} new products added to the list.", { count: answer.newProducts })}
            </span>
          )}
          {answer.skipped > 0 && <span className="caption">{t("{count} rows could not be read; the Owner sees which.", { count: answer.skipped })}</span>}
        </div>
      )}
      {answer && !answer.ok && <p className="merchant-form-error" role="alert">{t(answer.reason)}</p>}
      <p className="setup-note">{t("This page can only receive sales files. It shows no prices, costs or stock. The Owner can switch this link off at any time.")}</p>
    </div>
  );
}
