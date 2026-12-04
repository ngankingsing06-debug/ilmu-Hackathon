"use client";

import { useState } from "react";
import { useLanguage } from "../language";
import { translate } from "../locale";
import { rm } from "./format";

/**
 * A whole-order answer code handed to the Owner (review r4, B3): the Owner may say they misread it and
 * enter the total again, agree the total themselves (only when it is lower and within the order limit),
 * or say no discount, so the order stays at the comparison's prices. Used on Quotes and Needs you.
 *
 * A total far below the order (over the 15% floor) is likelier a misread than a discount (review r5,
 * R5-3): "Accept" first asks for an explicit "Yes, RM 30.00 for the whole order is right", and the
 * server refuses it without that yes.
 */
export function HeldAskActions({ ask, busy, onReenter, onAccept, onDecline }: {
  ask: { kind: "free_delivery" | "discount"; offeredTotal: number | null; askedTotal: number | null; canAccept: boolean; belowFloor: boolean };
  busy: boolean;
  onReenter: () => void;
  onAccept: (confirmed: boolean) => void;
  onDecline: () => void;
}) {
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [confirming, setConfirming] = useState(false);
  const offered = ask.offeredTotal;
  return (
    <>
      <div className="quotes-btns">
        {/* Code held it because the total looks wrong (or is over a limit): checking it again comes first. */}
        <button type="button" className="btn primary" disabled={busy} onClick={onReenter}>{t("I misread it: enter the total again")}</button>
        {ask.canAccept && offered !== null && !confirming && (
          <button type="button" className="btn" disabled={busy} onClick={() => (ask.belowFloor ? setConfirming(true) : onAccept(false))}>{t("Accept {total}", { total: rm(offered) })}</button>
        )}
        <button type="button" className="btn quiet link-btn" disabled={busy} onClick={onDecline}>{t(ask.kind === "discount" ? "No discount" : "Keep the delivery fee")}</button>
      </div>
      {confirming && offered !== null && ask.askedTotal !== null && (
        <div className="card amber" role="alert">
          <p className="body-text">
            {t("{total} is {percent}% less than the order ({order}). A discount that big is rare: check their message first.", {
              total: rm(offered), percent: Math.round((1 - offered / ask.askedTotal) * 100), order: rm(ask.askedTotal),
            })}
          </p>
          <div className="quotes-btns">
            <button type="button" className="btn" disabled={busy} onClick={() => onAccept(true)}>{t("Yes, {total} for the whole order is right", { total: rm(offered) })}</button>
            <button type="button" className="btn quiet link-btn" disabled={busy} onClick={() => setConfirming(false)}>{t("Cancel")}</button>
          </div>
        </div>
      )}
      <p className="caption">
        {ask.canAccept
          ? t("Accepting is your decision, not the assistant's: the order message confirms {total}.", { total: rm(offered!) })
          : offered !== null && ask.askedTotal !== null && offered < ask.askedTotal
            ? t("{total} is over your order limit: raise the limit to accept it, or say no.", { total: rm(offered) })
            : t("There is no lower total to accept: enter it again if you misread it, or say no.")}
      </p>
    </>
  );
}
