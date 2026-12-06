"use client";

import { useActionState, useState } from "react";
import { useLanguage } from "../language";
import { translate } from "../locale";

type LinkResult = { link: string; whatsapp: string | null } | { error: string } | null;
type SendResult = { status: "sent" | "prepared" | "failed" | "paused"; link: string | null; failure: string | null } | { error: string } | null;

/**
 * "Send their link on WhatsApp" (pic/stockvia-shop-5-negotiation.png, 23): one tap makes the Supplier's
 * one-time Telegram link (shown once: only its hash is kept), then the Owner sends it from WhatsApp or
 * copies it. Opening the page never makes a link.
 */
export function SupplierLinkForm({ supplier, again, make }: { supplier: number; again: boolean; make: (previous: LinkResult, form: FormData) => Promise<LinkResult> }) {
  const [made, submit, pending] = useActionState(make, null);
  const [copied, setCopied] = useState(false);
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  const ready = made && "link" in made ? made : null;
  if (ready) {
    return (
      <div className="supplier-link">
        <p className="enrol-link" aria-label={t("Their Telegram link")}>{ready.link}</p>
        {ready.whatsapp && <a className="btn primary sm" href={ready.whatsapp} target="_blank" rel="noreferrer">{t("Open WhatsApp to send it ›")}</a>}
        <button type="button" className="btn sm" onClick={() => navigator.clipboard?.writeText(ready.link).then(() => setCopied(true), () => undefined)}>
          {t(copied ? "Link copied" : "Copy link")}
        </button>
        <p className="caption">{t("It works once. When they tap it and press Start, they show here as Telegram ✓.")}</p>
      </div>
    );
  }
  return (
    <form action={submit} className="supplier-link">
      <input type="hidden" name="supplier" value={supplier} />
      {made && "error" in made && <p className="merchant-form-error" role="alert">{t(made.error)}</p>}
      <button type="submit" className="btn primary sm" disabled={pending} aria-busy={pending}>
        {t(pending ? "Making the link…" : again ? "Send a new link on WhatsApp ›" : "Send their link on WhatsApp ›")}
      </button>
    </form>
  );
}

/** The Owner's own message to a Supplier: on Telegram once they tapped the link, else prepared for WhatsApp. */
export function SupplierComposer({ supplier, send }: { supplier: number; send: (previous: SendResult, form: FormData) => Promise<SendResult> }) {
  const [result, submit, pending] = useActionState(send, null);
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  return (
    <form action={submit} className="card white supplier-composer">
      <input type="hidden" name="supplier" value={supplier} />
      <label className="caption" htmlFor="supplier-message">{t("Your message")}</label>
      <textarea id="supplier-message" className="field" name="text" rows={3} maxLength={4096} required />
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
      {result && "status" in result && result.status === "prepared" && result.link && (
        <a className="btn sm" href={result.link} target="_blank" rel="noreferrer">{t("Not on Telegram yet: send it from WhatsApp ›")}</a>
      )}
      {result && "status" in result && result.status === "failed" && <p className="merchant-form-error" role="alert">{result.failure}</p>}
      <button type="submit" className="btn primary sm" disabled={pending} aria-busy={pending}>{t(pending ? "Sending…" : "Send")}</button>
    </form>
  );
}
