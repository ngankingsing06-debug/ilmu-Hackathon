"use client";

/**
 * The two ways a reviewed manual purchase becomes a purchase order (user 2026-12-08): Send via Telegram, or
 * Record as already ordered. Each needs the Owner's tick first, and its button is off while it runs, so one tap
 * is one order.
 */
import { useActionState, useState } from "react";
import { useLanguage } from "../language";
import { translate } from "../locale";

type ActResult = { error: string } | { done: string; values?: Record<string, string | number> } | null;
type Act = (previous: ActResult, form: FormData) => Promise<ActResult>;

export function ConfirmedAct({ action, id, title, why, confirm, label, busy, primary, again, disabled }: {
  action: Act; id: number; title: string; why: string; confirm: string; label: string; busy: string; primary?: boolean;
  /** The last send got no answer: this send says the Owner checked the conversation. */
  again?: boolean;
  /** Why this way is not open (the Supplier is not on Telegram); the button is then off. */
  disabled?: string | null;
}) {
  const [result, submit, pending] = useActionState(action, null);
  const [ticked, setTicked] = useState(false);
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <form action={submit} className="card white manual-act">
      <input type="hidden" name="id" value={id} />
      {again && <input type="hidden" name="again" value="1" />}
      <b>{t(title)}</b>
      <p className="caption">{t(why)}</p>
      {disabled ? <p className="manual-off">{t(disabled)}</p> : (
        <>
          <label className="manual-confirm">
            <input type="checkbox" name="confirm" value="1" checked={ticked} onChange={(event) => setTicked(event.target.checked)} />
            <span>{t(confirm)}</span>
          </label>
          <button type="submit" className={primary ? "btn ready-yes sm" : "btn sm"} disabled={pending || !ticked} aria-busy={pending}>{t(pending ? busy : label)}</button>
        </>
      )}
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
    </form>
  );
}
