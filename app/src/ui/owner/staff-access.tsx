"use client";

import { useActionState, useState } from "react";
import { useLanguage } from "../language";
import { translate } from "../locale";

type Action = (previous: string, form: FormData) => Promise<string>;
type Enrolment = { link: string; code: string; label: string; expiresAt: string } | { error: string } | null;

/** "482913" → "482 913", easier to read out and type. */
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/**
 * Add a Staff phone (pic/stockvia-shop-4-purchasing.png, 15): one tap makes a one-time link and a 6-digit
 * code, shown once (only their hashes are kept). The link goes by WhatsApp; a link preview never uses it.
 */
export function EnrolPhone({ who, name, start }: { who: string; name: string | null; start: (previous: Enrolment, form: FormData) => Promise<Enrolment> }) {
  const [made, submit, pending] = useActionState(start, null);
  const [copied, setCopied] = useState(false);
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const ready = made && "code" in made ? made : null;
  const whatsapp = ready
    ? `https://wa.me/?text=${encodeURIComponent(t("Stockvia: open this on your phone and tap “Enrol this phone”. It works once, for 15 minutes. {link}", { link: ready.link }))}`
    : "";
  return (
    <div className="card white stack enrol-card">
      {ready ? (
        <>
          <p className="enrol-link" aria-label={t("One-time link")}>{ready.link}</p>
          <p className="strong">{name ? t("Open this on {name}'s phone", { name }) : t("Open this on the shared device")}</p>
          <p className="caption">{t("Works once, for 15 minutes. Then the PIN works only on that phone.")}</p>
          <a className="btn primary sm" href={whatsapp} target="_blank" rel="noreferrer">{t("Send link by WhatsApp ›")}</a>
          <button type="button" className="btn sm" onClick={() => navigator.clipboard?.writeText(ready.link).then(() => setCopied(true), () => undefined)}>
            {t(copied ? "Link copied" : "Copy link")}
          </button>
          <p className="caption">
            {t("iPhone? In the installed app, type code")} <b className="enrol-code">{spaced(ready.code)}</b>.{" "}
            {t("A link preview never uses the link; only “Enrol this phone” does.")}
          </p>
        </>
      ) : (
        <form action={submit} className="stack-form">
          <input type="hidden" name="who" value={who} />
          {who === "shared" && (
            <label className="caption">{t("Device name")}
              <input className="field" name="name" maxLength={40} defaultValue="POS computer" />
            </label>
          )}
          <p className="caption">{t("Works once, for 15 minutes. Then the PIN works only on that phone.")}</p>
          {made && "error" in made && <p className="merchant-form-error" role="alert">{t(made.error)}</p>}
          <button type="submit" className="btn primary sm" disabled={pending} aria-busy={pending}>{t(pending ? "Making the link…" : "Make the one-time link")}</button>
        </form>
      )}
    </div>
  );
}

/** A new Staff member with their 4-digit PIN. */
export function AddStaffForm({ add }: { add: Action }) {
  const [feedback, submit, pending] = useActionState(add, "");
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  return (
    <form action={submit} className="card white stack">
      <label className="caption">{t("Name")}
        <input className="field" name="name" maxLength={40} autoComplete="off" required />
      </label>
      <label className="caption">{t("Four-digit PIN")}
        <input className="field" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required />
      </label>
      {feedback && <p className="merchant-form-error" role="alert">{t(feedback)}</p>}
      <button type="submit" className="btn sm" disabled={pending} aria-busy={pending}>{t("Add Staff member")}</button>
    </form>
  );
}

/** The Owner sets a new PIN for someone who forgot theirs (also lifts their daily block). */
export function NewPinForm({ who, set }: { who: number; set: Action }) {
  const [feedback, submit, pending] = useActionState(set, "");
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  return (
    <form action={submit} className="new-pin">
      <input type="hidden" name="who" value={who} />
      <input className="field" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" aria-label={t("New PIN")} placeholder={t("New PIN")} required />
      <button type="submit" className="chip-select line" disabled={pending}>{t("Set PIN")}</button>
      {feedback && <span className="caption" role="status">{t(feedback)}</span>}
    </form>
  );
}
