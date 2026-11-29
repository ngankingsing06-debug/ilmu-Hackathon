"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "../icons";
import { amount, orderCode, returnCode, rm } from "./format";
import type { Outcome, Reply, Result, Tracking } from "./types";

type Stop = { label: string; state: "done" | "now" | "todo"; auto?: boolean };

/** A progress line (DESIGN.md "追踪条"): done stops black with a tick, the current one ringed, automatic ones grey. */
function Track({ stops, label }: { stops: Stop[]; label: string }) {
  return (
    <ol className="track" aria-label={label}>
      {stops.map((s) => (
        <li key={s.label} className={`${s.state}${s.auto ? " auto" : ""}`} aria-current={s.state === "now" ? "step" : undefined}>
          <span className="dot" aria-hidden="true">
            {s.state === "done" ? <Icon name="check" size={14} stroke={3} /> : s.state === "now" ? "?" : ""}
          </span>
          <span className="stop">
            {s.label}
            {s.auto ? " (auto)" : ""}
            <span className="visually-hidden">: {s.state === "done" ? "done" : s.state === "now" ? "waiting" : "not yet"}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

const REPLY_WORDS: Record<Reply, string> = { agreed: "Agreed", changed: "New price", declined: "Declined" };

/** Orders & returns (pic/06 screen 3). The Owner records replies, payment and Return outcomes. */
export function TrackingList({
  initial,
  reply,
  paid,
  outcome,
}: {
  initial: Tracking;
  reply: (orderId: number, reply: Reply) => Promise<Result<Tracking>>;
  paid: (orderId: number) => Promise<Result<Tracking>>;
  outcome: (returnId: number, outcome: Outcome) => Promise<Result<Tracking>>;
}) {
  const [t, setT] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<Result<Tracking>>) {
    setBusy(true);
    const result = await work();
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    setT(result.value);
  }

  const claims = t.returns.filter((r) => !r.onDelivery);
  const handedBack = t.returns.filter((r) => r.onDelivery);

  return (
    <>
      {error && (
        <p className="caption red-ink" role="alert">
          {error}
        </p>
      )}
      {t.orders.length === 0 && t.returns.length === 0 && (
        <section className="card">
          <p className="body-text">No orders or returns yet.</p>
          <Link href="/owner/bake-plan" className="btn sm" style={{ marginTop: 12 }}>
            Plan tomorrow <Icon name="right" />
          </Link>
        </section>
      )}

      {t.orders.map((o) => {
        const sent = o.status !== "confirmed";
        const received = o.status === "received";
        const declined = o.status === "cancelled";
        const stops: Stop[] = [
          { label: "Sent", state: sent ? "done" : "now" },
          { label: "Supplier replied", state: o.reply ? "done" : sent ? "now" : "todo" },
          { label: "Delivered", state: received ? "done" : "todo", auto: true },
          { label: "Inspected", state: received ? "done" : "todo", auto: true },
          { label: "Paid", state: o.paid ? "done" : received ? "now" : "todo" },
        ];
        return (
          <section key={o.id} className={`card stack${declined ? " off" : ""}`} aria-label={`${orderCode(o.id)} · ${o.supplier}`}>
            <div className="card-head">
              <h2 className="heading">
                {orderCode(o.id)} · {o.supplier}
              </h2>
              <span className="chip line-chip num">{o.monthly ? "monthly bill" : o.total === null ? "price unknown" : rm(o.total)}</span>
            </div>
            {declined ? (
              <p className="caption" style={{ marginTop: 6 }}>
                Declined by the supplier · not on the way any more.
              </p>
            ) : (
              <Track stops={stops} label={`${orderCode(o.id)} progress`} />
            )}
            {o.reply && !declined && <p className="caption">Supplier said: {REPLY_WORDS[o.reply]}. Delivered and Inspected update when staff receive it.</p>}
            {o.status === "sent" && !o.reply && (
              <>
                <p className="heading" style={{ fontSize: 14 }}>
                  What did they say?
                </p>
                <div className={o.contract || o.paid ? "pair" : "pair three-up"}>
                  {/* A contract Supplier's price is fixed: no "New price" (r5 nit 8). A paid order cannot be Declined (r6 nit 1). */}
                  {(["agreed", "changed", "declined"] as const).filter((r) => !(r === "changed" && o.contract) && !(r === "declined" && o.paid)).map((r) => (
                    <button key={r} type="button" className="btn sm" disabled={busy} onClick={() => run(() => reply(o.id, r))}>
                      {REPLY_WORDS[r]}
                    </button>
                  ))}
                </div>
              </>
            )}
            {received && !o.paid && !o.monthly && (
              <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => paid(o.id))}>
                Mark paid
              </button>
            )}
          </section>
        );
      })}

      {claims.map((r) => {
        const answered = ["replied", "refused", "credited", "replaced", "refunded"].includes(r.status);
        const finished = ["credited", "replaced", "refunded", "refused"].includes(r.status);
        const stops: Stop[] = [
          { label: "Sent", state: r.status === "draft" ? "now" : "done" },
          { label: r.status === "refused" ? "Declined" : "Supplier OK / Declined", state: answered ? "done" : r.status === "requested" ? "now" : "todo" },
          { label: "Credited or replaced", state: finished && r.status !== "refused" ? "done" : r.status === "replied" ? "now" : "todo" },
        ];
        return (
          <section key={r.id} className={`card stack${finished ? "" : " spoiled"}`} aria-label={`${returnCode(r.id)} · Return`}>
            <div className="card-head">
              <h2 className="heading">
                {returnCode(r.id)} · Return · {r.supplier}
              </h2>
              {r.value !== null && <b className="red-ink num">{rm(r.value)}</b>}
            </div>
            <p className="caption">
              {r.ingredient} × {amount(r.quantity, r.unit)}
            </p>
            <Track stops={stops} label={`${returnCode(r.id)} progress`} />
            {r.status === "draft" && (
              <p className="caption">
                Not sent yet · window ends {r.windowEnds} ·{" "}
                <Link href="/owner/messages" className="ink">
                  send it
                </Link>
              </p>
            )}
            {r.status === "requested" && (
              <div className="pair">
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => outcome(r.id, "ok"))}>
                  Supplier OK
                </button>
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => outcome(r.id, "declined"))}>
                  Declined
                </button>
              </div>
            )}
            {r.status === "replied" && (
              <div className="pair">
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => outcome(r.id, "credited"))}>
                  Credited
                </button>
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => outcome(r.id, "replaced"))}>
                  Replaced
                </button>
              </div>
            )}
          </section>
        );
      })}

      {handedBack.map((r) => (
        <section key={r.id} className="card">
          <div className="row-main">
            <span className="row-name">
              {returnCode(r.id)} · {r.supplier}
              <span className="caption" style={{ display: "block" }}>
                {r.ingredient} × {amount(r.quantity, r.unit)}
              </span>
            </span>
            <span className="chip line-chip">Returned on delivery</span>
          </div>
        </section>
      ))}
    </>
  );
}
