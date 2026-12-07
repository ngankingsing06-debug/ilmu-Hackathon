"use client";

import { Text, useLanguage } from "../language";
import { explain } from "../locale";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "../icons";
import { amount, returnCode, rm } from "./format";
import type { Outcome, Result, Tracking } from "./types";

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

/** Returns on Orders & returns (pic/06 screen 3): the Owner records each Return's outcome. Orders have their own pages. */
export function TrackingList({
  initial,
  outcome,
  otherOrders = 0,
}: {
  /** Orders the page lists elsewhere ("From Yes to paid"): no "No orders" card then. */
  otherOrders?: number;
  initial: Tracking;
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
      {t.returns.length === 0 && otherOrders === 0 && (
        <section className="card">
          <p className="body-text"><Text>{"No orders or returns yet."}</Text></p>
          <Link href="/owner/replenishment" className="btn sm" style={{ marginTop: 12 }}>
            <Text>{"Plan tomorrow"}</Text> <Icon name="right" />
          </Link>
        </section>
      )}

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
