"use client";

import Link from "next/link";
import { Icon } from "../icons";
import { Stepper } from "../stepper";
import { thumb } from "../thumbs";
import { amount, rm } from "./format";
import type { Buy, BuyLine, Result } from "./types";
import { useSaves } from "./use-saves";

const lineTotal = (l: BuyLine) => (l.unitPrice === null ? null : Math.round(l.quantity * l.unitPrice * 100) / 100);
const sum = (values: (number | null)[]) => (values.some((v) => v === null) ? null : Math.round(values.reduce<number>((s, v) => s + (v ?? 0), 0) * 100) / 100);

/**
 * What to buy (pic/05 screen 2): one card per Supplier, each line with its formula; the stepper
 * counts packs, and the totals follow at once (saved in the background).
 */
export function BuyForm({ buy, setQuantity }: { buy: Buy; setQuantity: (lineId: number, quantity: number) => Promise<Result<Buy>> }) {
  const { value, setValue, error, saving, save } = useSaves(buy);
  const orders = value.orders.map((o) => ({ ...o, total: sum(o.lines.map(lineTotal)) }));
  const total = sum(orders.map((o) => o.total));
  // Rejected at receiving today: never in stock. Said on the line that buys it, or at the top when nothing does.
  const rejected = new Map<string, number>();
  for (const r of value.rejectedToday) rejected.set(r.ingredient, (rejected.get(r.ingredient) ?? 0) + r.quantity);
  const unitOf = new Map(value.rejectedToday.map((r) => [r.ingredient, r.unit]));
  const onLines = new Set([...orders.flatMap((o) => o.lines.map((l) => l.ingredient)), ...value.unassigned.map((l) => l.ingredient)]);
  const notBought = [...rejected].filter(([ingredient]) => !onLines.has(ingredient));

  function set(line: BuyLine, packs: number) {
    const quantity = Math.round(packs * line.packSize * 1000) / 1000;
    setValue((b) => ({ ...b, orders: b.orders.map((o) => ({ ...o, lines: o.lines.map((l) => (l.id === line.id ? { ...l, quantity } : l)) })) }));
    save(() => setQuantity(line.id, quantity));
  }

  return (
    <>
      <div className="total-bar" aria-live="polite">
        <span className="caption">Total tonight</span>
        <b className="chip solid num">{total === null ? "price unknown" : rm(total)}</b>
      </div>

      {notBought.length > 0 && (
        <section className="card spoiled" aria-label="Rejected at receiving today">
          <h2 className="heading with-icon red-ink">
            <Icon name="ret" size={18} />
            Rejected at receiving today
          </h2>
          <p className="body-text" style={{ marginTop: 6 }}>
            {notBought.map(([ingredient, q], i) => (
              <span key={ingredient}>
                {i > 0 && ", "}
                <b className="ink">
                  {ingredient} × {amount(q, unitOf.get(ingredient) ?? "")}
                </b>
              </span>
            ))}{" "}
            · not counted in stock. What is in stock still covers tomorrow without them.
          </p>
        </section>
      )}

      {value.short.length > 0 && (
        <section className="card black" aria-label="Short before the delivery">
          <h2 className="heading with-icon">
            <Icon name="info" size={18} />
            Short before this order arrives
          </h2>
          <p className="on-black-muted" style={{ marginTop: 6 }}>
            Tomorrow&apos;s bake starts before the delivery. With what is in stock now, it is short of{" "}
            {value.short.map((s, i) => (
              <span key={s.ingredient}>
                {i > 0 && (i === value.short.length - 1 ? " and " : ", ")}
                <b className="white-ink">
                  {s.ingredient} {amount(s.short, s.unit)}
                </b>
              </span>
            ))}
            . Buy some tonight, or bake a little less.
          </p>
        </section>
      )}

      {orders.length === 0 && (
        <section className="card">
          <p className="body-text">{value.sentTonight > 0 ? "Tomorrow's orders are sent." : "Nothing to buy for tomorrow: stock and orders on the way cover the plan."}</p>
          <Link href="/owner/orders" className="btn sm" style={{ marginTop: 12 }}>
            Orders &amp; returns <Icon name="right" />
          </Link>
        </section>
      )}

      {orders.map((o) => (
        <section key={o.id} className="card" aria-label={`Order to ${o.supplier}`}>
          <div className="card-head">
            <h2 className="heading">{o.supplier}</h2>
            {o.contract ? (
              <span className="chip line-chip">
                <Icon name="lock" size={14} /> contract price
              </span>
            ) : (
              <span className="num caption">{o.total === null ? "" : rm(o.total)}</span>
            )}
          </div>
          <ul className="list">
            {o.lines.map((l) => {
              const packs = Math.round(l.quantity / l.packSize);
              const changed = l.quantity !== l.suggested;
              const lt = lineTotal(l);
              return (
                <li key={l.id} className="row-item">
                  <div className="row-main">
                    <span className="thumb sm" aria-hidden="true">
                      {thumb(l.ingredient)}
                    </span>
                    <span className="row-name">
                      {l.ingredient} <b className="num">{amount(l.quantity, l.unit)}</b>
                    </span>
                    <b className="num line-total">{lt === null ? "—" : rm(lt)}</b>
                  </div>
                  <div className="row-main">
                    <Stepper label={`${l.ingredient} packs`} value={packs} changed={changed} onChange={(v) => set(l, v)} max={999} />
                    <span className="caption">
                      pack{packs === 1 ? "" : "s"} of {amount(l.packSize, l.unit)}
                    </span>
                  </div>
                  {rejected.has(l.ingredient) && (
                    <p className="caption rejected-note">
                      {amount(rejected.get(l.ingredient)!, l.unit)} rejected at receiving today · not counted in stock
                    </p>
                  )}
                  <p className="caption">
                    {l.explanation}
                    {changed && (
                      <b className="ink">
                        {" "}
                        · you changed {amount(l.suggested, l.unit)} → {amount(l.quantity, l.unit)}
                      </b>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {value.unassigned.length > 0 && (
        <section className="card white">
          <h2 className="heading">No supplier set</h2>
          <ul className="list">
            {value.unassigned.map((l) => (
              <li key={l.ingredient} className="row-item">
                <div className="row-main">
                  <span className="row-name">{l.ingredient}</span>
                  <b className="num">{amount(l.quantity, l.unit)}</b>
                </div>
                {rejected.has(l.ingredient) && (
                  <p className="caption rejected-note">
                    {amount(rejected.get(l.ingredient)!, l.unit)} rejected at receiving today · not counted in stock
                  </p>
                )}
                <p className="caption">{l.explanation}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="caption">Stock that expires before it is used is not counted. Pack sizes come from each supplier.</p>

      <div className="footer">
        {error && (
          <p className="caption red-ink" role="alert" style={{ textAlign: "center" }}>
            {error}
          </p>
        )}
        <Link href="/owner/messages" className="btn primary" aria-disabled={saving} onClick={(e) => saving && e.preventDefault()}>
          {saving ? "Saving…" : "Next · draft the messages"} <Icon name="right" />
        </Link>
      </div>
    </>
  );
}
