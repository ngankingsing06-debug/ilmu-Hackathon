"use client";

import { useActionState, type ReactNode } from "react";
import { useLanguage } from "../language";
import { translate } from "../locale";

type ActResult =
  | { error: string }
  | { done: string; values?: Record<string, string | number>; link?: string | null; lines?: { text: string; values: Record<string, string | number> }[] }
  | null;
type Act = (previous: ActResult, form: FormData) => Promise<ActResult>;

/**
 * One tap of the negotiation screens (Yes, No, paste, type the prices, ask for quotes): the form, its
 * hidden values, and what happened, or the error, under it. `children` are the form's own fields.
 */
export function ActForm({
  action, label, busy, className = "btn primary sm", hidden = {}, children, formClass,
}: {
  action: Act; label: string; busy: string; className?: string; hidden?: Record<string, string | number>; children?: ReactNode; formClass?: string;
}) {
  const [result, submit, pending] = useActionState(action, null);
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <form action={submit} className={formClass ?? "act-form"}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {children}
      <button type="submit" className={className} disabled={pending} aria-busy={pending}>{t(pending ? busy : label)}</button>
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
      {result && "done" in result && (
        <div className="act-done" role="status">
          <p className="caption">{t(result.done, result.values)}</p>
          {result.lines?.map((l, i) => <p key={i} className="caption">{t(l.text, { ...l.values, reason: t(String(l.values.reason ?? "")) })}</p>)}
          {result.link && <a className="btn sm" href={result.link} target="_blank" rel="noreferrer">{t("Send it from WhatsApp ›")}</a>}
        </div>
      )}
    </form>
  );
}

/** "Automatic sending" (pic/stockvia-shop-5-negotiation.png, 23): off pauses every message Stockvia would send. */
export function AutoSendSwitch({ on, action }: { on: boolean; action: Act }) {
  const [result, submit, pending] = useActionState(action, null);
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <form action={submit} className="card white auto-send">
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <div className="connection-head">
        <label htmlFor="auto-send"><b>{t("Automatic sending")}</b></label>
        <input
          id="auto-send" type="checkbox" role="switch" className="switch" checked={on} disabled={pending} aria-busy={pending}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        />
      </div>
      <p className="caption">{t(on ? "On: Stockvia sends quote requests, counter-offers within your limits, and the orders you said Yes to." : "Off: nothing goes out. Stockvia keeps each message waiting until you turn it on.")}</p>
      <p className="caption">{t("Off pauses every message Stockvia would send.")}</p>
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
      {result && "done" in result && <p className="caption" role="status">{t(result.done, result.values)}</p>}
    </form>
  );
}
