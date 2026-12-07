"use client";

import { Text, useLanguage } from "../language";
import Link from "next/link";
import { explain, translate } from "../locale";
import { Icon } from "../icons";
import { Stepper } from "../stepper";
import { ProductPhoto } from "../product-photo";
import { amount, rm } from "./format";
import type { Buy, BuyLine, Result } from "./types";
import { useSaves } from "./use-saves";
import { buyTotals } from "./buy-totals";

const lineTotal = (l: BuyLine) => (l.unitPrice === null ? null : Math.round(l.quantity * l.unitPrice * 100) / 100);

/**
 * What to buy (pic/05 screen 2): one card per Supplier, each line with its formula; the stepper
 * counts packs, and the totals follow at once (saved in the background).
 */
export function BuyForm({ buy, setQuantity, quotesPending = false, readyNext = false }: {
  buy: Buy;
  /** The real shop: the next step is Ready to order, not the demo's Compare quotes (build review r3). */
  readyNext?: boolean;
  setQuantity: (lineId: number, quantity: number) => Promise<Result<Buy>>;
  /** The Quotes comparison is not used yet: these totals are at the prices on record (review r4). */
  quotesPending?: boolean;
}) {
  const { value, setValue, error, saving, save } = useSaves(buy);
  const locale = useLanguage();
  // The server's totals only (review r4, B1): delivery included, a whole-order discount taken off.
  // While a change is saving they are the last saved ones, marked "Saving…".
  const totals = buyTotals(value);
  const orders = value.orders.map((o) => ({ ...o, ...totals.orders.get(o.id)! }));
  const total = totals.total;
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
        <span className="caption"><Text>{"Total tonight"}</Text></span>
        <b className="chip solid num">{saving ? translate(locale, "Saving…") : total !== null ? rm(total) : value.pricedSoFar !== undefined && value.unpriced?.length
          ? translate(locale, value.unpriced.length === 1 ? "{amount} + 1 item without a price" : "{amount} + {count} items without a price", { amount: rm(value.pricedSoFar), count: value.unpriced.length })
          : translate(locale, "price unknown")}</b>
      </div>
      {total === null && !saving && value.unpriced && value.unpriced.length > 0 && (
        <p className="caption">{translate(locale, "No price on record for {items}: ask the Supplier, or import a chat or price list.", { items: value.unpriced.join(", ") })}</p>
      )}
      {quotesPending && (
        <p className="caption">{translate(locale, "At the prices on record. Quotes compares these lines across Suppliers; its totals, with any deal you agree, become tonight's orders when you press Next · messages there.")}</p>
      )}

      {notBought.length > 0 && (
        <section className="card spoiled" aria-label="Rejected at receiving today">
          <h2 className="heading with-icon red-ink">
            <Icon name="ret" size={18} />
            <Text>{"Rejected at receiving today"}</Text>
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
            <Text>{"Short before this order arrives"}</Text>
          </h2>
          <ul className="list shortage-list" aria-label="Projected shortages by product">
            {value.short.map((item) => (
              <li key={item.ingredient}>
                <span>{item.ingredient}</span>
                <b className="num">{amount(item.short, item.unit)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}

      {orders.length === 0 && (
        <section className="card">
          <p className="body-text"><Text>{value.sentTonight > 0 ? "Tomorrow's orders are sent." : "Nothing to buy for tomorrow: stock and orders on the way cover the plan."}</Text></p>
          <p className="caption" style={{ marginTop: 6 }}><Text>{"What sold today must be in first: check Today's sales import, then come back."}</Text></p>
          <div className="quotes-btns" style={{ marginTop: 12 }}>
            <Link href="/owner" className="btn sm primary quotes-act"><Text>{"Today"}</Text> <Icon name="right" /></Link>
            <Link href="/owner/orders" className="btn sm quotes-act">
              <Text>{"Orders & returns"}</Text> <Icon name="right" />
            </Link>
          </div>
        </section>
      )}

      {orders.map((o) => (
        <section key={o.id} className="card" aria-label={`Order to ${o.supplier}`}>
          <div className="card-head">
            <h2 className="heading">{o.supplier}</h2>
            {o.contract ? (
              <span className="chip line-chip">
                <Icon name="lock" size={14} /><Text>{"contract price"}</Text>
              </span>
            ) : (
              <span className="num caption">
                {o.total === null ? "" : o.agreedFrom !== null
                  ? <Text values={{ total: rm(o.total), was: rm(o.agreedFrom) }}>{"Agreed {total} (was {was})"}</Text>
                  : rm(o.total)}
              </span>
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
                      <ProductPhoto name={l.ingredient} />
                    </span>
                    <span className="row-name">
                      {l.ingredient} <b className="num">{amount(l.quantity, l.unit)}</b>
                    </span>
                    <b className="num line-total">{lt === null ? "—" : rm(lt)}</b>
                  </div>
                  <div className="row-main">
                    <Stepper label={`${l.ingredient} cases`} value={packs} changed={changed} onChange={(v) => set(l, v)} max={999} />
                    <span className="caption">
                      <Text values={{ size: amount(l.packSize, l.unit) }}>{packs === 1 ? "case of {size}" : "cases of {size}"}</Text> <Text>selling packs</Text>
                    </span>
                  </div>
                  {rejected.has(l.ingredient) && (
                    <p className="caption rejected-note">
                      <Text values={{ count: amount(rejected.get(l.ingredient)!, l.unit) }}>{"{count} rejected at receiving today · not counted in stock"}</Text>
                    </p>
                  )}
                  <p className="caption">
                    {explain(locale, l.explanation)}
                    {changed && (
                      <b className="ink">
                        {" "}
                        <Text values={{ from: amount(l.suggested, l.unit), to: amount(l.quantity, l.unit) }}>{"· you changed {from} → {to}"}</Text>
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
          <h2 className="heading"><Text>{"No supplier set"}</Text></h2>
          <ul className="list">
            {value.unassigned.map((l) => (
              <li key={l.ingredient} className="row-item">
                <div className="row-main">
                  <span className="row-name">{l.ingredient}</span>
                  <b className="num">{amount(l.quantity, l.unit)}</b>
                </div>
                {rejected.has(l.ingredient) && (
                  <p className="caption rejected-note">
                    <Text values={{ count: amount(rejected.get(l.ingredient)!, l.unit) }}>{"{count} rejected at receiving today · not counted in stock"}</Text>
                  </p>
                )}
                <details className="inline-evidence"><summary><Text>View calculation</Text></summary>
                  <p className="caption">{explain(locale, l.explanation)}</p></details>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="caption"><Text>{"Stock expiring before use is excluded."}</Text></p>

      <div className="footer">
        {error && (
          <p className="caption red-ink" role="alert" style={{ textAlign: "center" }}>
            {explain(locale, error)}
          </p>
        )}
        <Link href={readyNext ? "/owner/ready" : "/owner/quotes"} className="btn primary" aria-disabled={saving} onClick={(e) => saving && e.preventDefault()}>
          <Text>{saving ? "Saving…" : readyNext ? "Next · Ready to order" : "Next · compare quotes"}</Text> <Icon name="right" />
        </Link>
      </div>
    </>
  );
}
