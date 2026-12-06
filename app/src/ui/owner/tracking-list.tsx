"use client";

import { Text, useLanguage } from "../language";
import { explain, localeTags } from "../locale";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "../icons";
import { amount, orderCode, returnCode, rm } from "./format";
import type { Outcome, Reply, Result, Tracking } from "./types";

type Stop = { label: string; state: "done" | "now" | "todo"; auto?: boolean; negative?: boolean };

/** A progress line (DESIGN.md "追踪条"): done stops black with a tick, the current one ringed, automatic ones grey. */
function Track({ stops, label }: { stops: Stop[]; label: string }) {
  return (
    <ol className="track" aria-label={label}>
      {stops.map((s) => (
        <li key={s.label} className={`${s.state}${s.auto ? " auto" : ""}${s.negative ? " negative" : ""}`} aria-current={s.state === "now" ? "step" : undefined}>
          <span className="dot" aria-hidden="true">
            {s.negative ? <Icon name="x" size={14} /> : s.state === "done" ? <Icon name="check" size={14} stroke={3} /> : s.state === "now" ? <Icon name="clock" size={14} /> : ""}
          </span>
          <span className="stop">
            <Text>{s.label}</Text>
            {s.auto && <> <Text>(auto)</Text></>}
            <span className="visually-hidden">: <Text>{s.state === "done" ? "done" : s.state === "now" ? "waiting" : "not yet"}</Text></span>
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
  terms,
  outcome,
  orders: showOrders = true,
  otherOrders = 0,
}: {
  /** false in the real shop: its orders are followed from Yes to paid on their own pages; only Returns show here. */
  orders?: boolean;
  /** Orders the page lists elsewhere (the real shop's "From Yes to paid"): no "No orders" card then. */
  otherOrders?: number;
  initial: Tracking;
  reply: (orderId: number, reply: Reply) => Promise<Result<Tracking>>;
  paid: (orderId: number) => Promise<Result<Tracking>>;
  terms: (orderId: number, dueOn: string) => Promise<Result<Tracking>>;
  outcome: (returnId: number, outcome: Outcome) => Promise<Result<Tracking>>;
}) {
  const locale = useLanguage();
  const [t, setT] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<Result<Tracking>>) {
    setBusy(true);
    const result = await work().catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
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
          {explain(locale, error)}
        </p>
      )}
      {(!showOrders || t.orders.length === 0) && t.returns.length === 0 && otherOrders === 0 && (
        <section className="card">
          <p className="body-text"><Text>{"No orders or returns yet."}</Text></p>
          <Link href="/owner/replenishment" className="btn sm" style={{ marginTop: 12 }}>
            <Text>{"Plan tomorrow"}</Text> <Icon name="right" />
          </Link>
        </section>
      )}

      {(showOrders ? t.orders : []).map((o) => {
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
          <section key={o.id} className={`card stack tracking-card${declined ? " tracking-cancelled" : ""}`} aria-label={`${orderCode(o.id)} · ${o.supplier}`}>
            <header className="tracking-head">
              <div><span className="caption">{orderCode(o.id)} · <Text>{declined ? "Cancelled" : received ? "Received" : sent ? "Sent" : "Confirmed"}</Text></span>
                <h2 className="heading">{o.supplier}</h2>
              </div>
              <div className="tracking-amount">
                <b className="num">{o.total === null ? <Text>price unknown</Text> : rm(o.total)}</b>
                {o.monthly && <span className="caption"><Text>Monthly terms</Text></span>}
                {o.paid && <span className="status-good"><Text>Paid</Text></span>}
              </div>
            </header>
            {declined ? (
              <p className="caption" style={{ marginTop: 6 }}>
                <Text>Declined by the supplier · not on the way any more.</Text>
              </p>
            ) : (
              <Track stops={stops} label={`${orderCode(o.id)} progress`} />
            )}
            {o.reply && !declined && <p className="caption"><Text>{"Supplier said:"}</Text> <strong data-response={o.reply}><Text>{REPLY_WORDS[o.reply]}</Text></strong></p>}
            {o.status === "sent" && !o.reply && (
              <>
                <div className={o.contract || o.paid ? "pair" : "pair three-up"}>
                  {/* A contract Supplier's price is fixed: no "New price" (r5 nit 8). A paid order cannot be Declined (r6 nit 1). */}
                  {(["agreed", "changed", "declined"] as const).filter((r) => !(r === "changed" && o.contract) && !(r === "declined" && o.paid)).map((r) => (
                    <button key={r} type="button" className="btn sm supplier-response" data-response={r} disabled={busy} onClick={() => run(() => reply(o.id, r))}>
                      <Text>{REPLY_WORDS[r]}</Text>
                    </button>
                  ))}
                </div>
              </>
            )}
            {o.paymentDueOn && <p className="caption"><Text>Payment due</Text> · {new Intl.DateTimeFormat(localeTags[locale], { dateStyle: "medium", timeZone: "UTC" }).format(new Date(o.paymentDueOn + "T00:00:00Z"))}</p>}
            {!declined && !o.paid && (
              <details className="payment-terms">
                <summary className="caption"><Text>Record monthly terms</Text></summary>
                <form className="payment-form" onSubmit={(event) => {
                  event.preventDefault();
                  const date = String(new FormData(event.currentTarget).get("dueOn") ?? "");
                  void run(() => terms(o.id, date));
                }}>
                  <label className="caption"><Text>Payment due date</Text><input className="field" name="dueOn" type="date" defaultValue={o.paymentDueOn ?? ""} required disabled={busy} /></label>
                  <button type="submit" className="btn sm" disabled={busy}><Text>Save monthly terms</Text></button>
                </form>
              </details>
            )}
            {received && !o.paid && (
              <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => paid(o.id))}>
                <Text>{"Mark paid"}</Text>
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
          { label: r.status === "refused" ? "Declined" : "Supplier OK / Declined", state: answered ? "done" : r.status === "requested" ? "now" : "todo", negative: r.status === "refused" },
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
                <Link href="/owner/messages" className="ink"><Text>{"send it"}</Text>
                </Link>
              </p>
            )}
            {r.status === "requested" && (
              <div className="pair">
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => outcome(r.id, "ok"))}>
                  <Text>{"Supplier OK"}</Text>
                </button>
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => outcome(r.id, "declined"))}>
                  <Text>{"Declined"}</Text>
                </button>
              </div>
            )}
            {r.status === "replied" && (
              <div className="pair">
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => outcome(r.id, "credited"))}>
                  <Text>{"Credited"}</Text>
                </button>
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => outcome(r.id, "replaced"))}>
                  <Text>{"Replaced"}</Text>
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
            <span className="chip line-chip"><Text>{"Returned on delivery"}</Text></span>
          </div>
        </section>
      ))}
    </>
  );
}
