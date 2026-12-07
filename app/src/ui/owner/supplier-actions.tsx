"use client";

import { useActionState, useState } from "react";
import { useLanguage } from "../language";
import { translate } from "../locale";

type LinkResult = { link: string; invite: string; qr: { size: number; path: string } } | { error: string } | null;
type SendResult = { status: "sent" | "prepared" | "failed" | "paused"; waitsFor: "link" | "switch" | null; failure: string | null } | { error: string } | null;

/**
 * "Make their Telegram link" (pic/suppliers-telegram/01, 02): one tap makes the Supplier's one-time Telegram link
 * (shown once: only its hash is kept). The Supplier scans its QR code face to face, or the Owner copies the link or
 * shares the invitation with the phone's own share sheet (any app they choose). Opening the page never makes a link.
 */
export function SupplierLinkForm({ supplier, name, again, waiting, make }: {
  supplier: number; name: string; again: boolean; waiting: number; make: (previous: LinkResult, form: FormData) => Promise<LinkResult>;
}) {
  const [made, submit, pending] = useActionState(make, null);
  const [copied, setCopied] = useState(false);
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const ready = made && "link" in made ? made : null;
  if (ready) {
    const share = () => {
      if (typeof navigator.share === "function") navigator.share({ text: ready.invite }).catch(() => undefined);
      else navigator.clipboard?.writeText(ready.invite).then(() => setCopied(true), () => undefined);
    };
    return (
      <div className="supplier-link tg-link">
        <svg className="tg-qr" viewBox={`0 0 ${ready.qr.size} ${ready.qr.size}`} role="img" aria-label={t("QR code of their Telegram link")} shapeRendering="crispEdges">
          <rect width={ready.qr.size} height={ready.qr.size} className="tg-qr-paper" />
          <path d={ready.qr.path} className="tg-qr-ink" />
        </svg>
        <div className="tg-link-body">
          <b>{t("Their Telegram link")}</b>
          <p className="enrol-link">{ready.link}</p>
          <div className="tg-row">
            <button type="button" className="btn primary sm" onClick={() => navigator.clipboard?.writeText(ready.link).then(() => setCopied(true), () => undefined)}>
              {t(copied ? "Link copied" : "Copy link")}
            </button>
            <button type="button" className="btn sm" onClick={share}>{t("Share…")}</button>
          </div>
          <p className="caption">{t("Let them scan the code with their phone camera, or send the link any way you like. It works once, only for {supplier}. When they tap it and press Start, they show here as Telegram ✓.", { supplier: name })}</p>
          {waiting > 0 && <p className="caption">{t(waiting === 1 ? "1 message waits for them." : "{count} messages wait for them.", { count: waiting })}</p>}
        </div>
      </div>
    );
  }
  return (
    <form action={submit} className="supplier-link">
      <input type="hidden" name="supplier" value={supplier} />
      {made && "error" in made && <p className="merchant-form-error" role="alert">{t(made.error)}</p>}
      <button type="submit" className="btn primary sm" disabled={pending} aria-busy={pending}>
        {t(pending ? "Making the link…" : again ? "Make a new link ›" : "Make their Telegram link ›")}
      </button>
    </form>
  );
}

/** The Owner's own message to a Supplier: on Telegram once they tapped the link, else it waits for their tap. */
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
      {result && "status" in result && result.status === "paused" && (
        <p className="caption" role="status">{t(result.waitsFor === "link" ? "Waiting: it goes out on Telegram when they tap their link." : "Waiting: automatic sending is off.")}</p>
      )}
      {result && "status" in result && result.status === "failed" && <p className="merchant-form-error" role="alert">{result.failure}</p>}
      <button type="submit" className="btn primary sm" disabled={pending} aria-busy={pending}>{t(pending ? "Sending…" : "Send")}</button>
    </form>
  );
}
