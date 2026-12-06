"use client";

import { useActionState, useState } from "react";
import { useLanguage } from "./language";
import { translate } from "./locale";

type Action = (previous: string, form: FormData) => Promise<string>;

/** The real shop's sign-in forms (pic/stockvia-shop-4-purchasing.png, 14): errors come back as words. */
function Feedback({ text }: { text: string }) {
  const locale = useLanguage();
  return text ? <p className="merchant-form-error" role="alert">{translate(locale, text)}</p> : null;
}

/** First sign-in: the Owner replaces the team's starting password. */
export function ChoosePasswordForm({ choose }: { choose: Action }) {
  const [feedback, submit, pending] = useActionState(choose, "");
  const [show, setShow] = useState(false);
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  return (
    <form className="merchant-credentials" action={submit} noValidate>
      <div className="merchant-password">
        <label htmlFor="new-password">{t("New password (10+ characters)")}</label>
        <input className="field" id="new-password" name="password" type={show ? "text" : "password"} autoComplete="new-password" minLength={10} maxLength={1024} required />
        <button type="button" onClick={() => setShow(!show)}>{t(show ? "Hide password" : "Show password")}</button>
      </div>
      <Feedback text={feedback} />
      <button type="submit" className="btn primary" disabled={pending} aria-busy={pending}>{t(pending ? "Saving…" : "Save and continue")}</button>
    </form>
  );
}

/** Staff on an enrolled device: pick your name, type your PIN. */
export function StaffPinForm({ staff, signIn }: { staff: { id: number; name: string }[]; signIn: Action }) {
  const [feedback, submit, pending] = useActionState(signIn, "");
  const [who, setWho] = useState(staff.length === 1 ? staff[0]!.id : 0);
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  return (
    <form className="merchant-credentials" action={submit} noValidate>
      <fieldset className="merchant-staff-names">
        <legend>{t("Who are you?")}</legend>
        <div className="chips">
          {staff.map((s) => (
            <button key={s.id} type="button" className="chip-select" aria-pressed={who === s.id} onClick={() => setWho(s.id)}>{s.name}</button>
          ))}
        </div>
      </fieldset>
      <input type="hidden" name="staff" value={who || ""} />
      <label>{t("Four-digit PIN")}
        <input className="field merchant-pin" type="password" name="pin" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required />
      </label>
      <Feedback text={feedback} />
      <button type="submit" className="btn primary" disabled={pending || !who} aria-busy={pending}>{t(pending ? "Signing in…" : "Sign in")}</button>
    </form>
  );
}

/** iPhone's installed app (no cookies shared with Safari): the Owner's 6-digit code enrols this phone. */
export function EnrolCodeForm({ enrol }: { enrol: Action }) {
  const [feedback, submit, pending] = useActionState(enrol, "");
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  return (
    <form className="merchant-credentials" action={submit} noValidate>
      <label>{t("Code from the Owner's screen")}
        <input className="field merchant-pin" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="482 913" required />
      </label>
      <Feedback text={feedback} />
      <button type="submit" className="btn primary" disabled={pending} aria-busy={pending}>{t(pending ? "Enrolling…" : "Enrol this phone")}</button>
    </form>
  );
}
