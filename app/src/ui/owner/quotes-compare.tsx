"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "../icons";
import { Text, useLanguage } from "../language";
import { explain, translate } from "../locale";
import { ProductPhoto } from "../product-photo";
import { amount, rm } from "./format";
import { HeldAskActions } from "./held-order-ask";
import { dayShort, dayWeek, timeOf } from "./quote-format";
import type { OrderAsk, QuoteItem, QuoteOption, Quotes, Result } from "./types";

type Draft = { supplier: string; text: string; link: string; demo: boolean };

/**
 * Step 3 · Quotes (pic/stockvia-quotes-1, phone in -5): tonight's draft lines compared as one order,
 * each item's quotes with the one in the recommended order first, room to negotiate decided by code,
 * items nobody quoted and contract items. "Next · messages" makes the comparison tonight's orders.
 */
export function QuotesCompare({
  quotes: q,
  draftCounterOffer,
  askForQuote,
  markQuoteRequestSent,
  applyComparison,
  chooseSupplier,
  draftOrderAsk,
  markOrderAskSent,
  answerOrderAsk,
  reenterOrderAsk,
  acceptOrderAskAsOwner,
  declineOrderAsk,
}: {
  quotes: Quotes;
  reenterOrderAsk: (supplierId: number) => Promise<Result<Quotes>>;
  acceptOrderAskAsOwner: (supplierId: number, confirmed?: boolean) => Promise<Result<Quotes>>;
  declineOrderAsk: (supplierId: number) => Promise<Result<Quotes>>;
  chooseSupplier: (ingredientId: number, supplierId: number | null) => Promise<Result<Quotes>>;
  draftOrderAsk: (supplierId: number) => Promise<Result<Draft>>;
  markOrderAskSent: (supplierId: number) => Promise<Result<Quotes>>;
  answerOrderAsk: (supplierId: number, text: string, deliveryFee: number | null, total: number | null) => Promise<Result<Quotes>>;
  draftCounterOffer: (ingredientId: number, supplierId: number) => Promise<Result<{ id: number }>>;
  askForQuote: (ingredientId: number, supplierId: number) => Promise<Result<Draft>>;
  markQuoteRequestSent: (ingredientId: number, supplierId: number) => Promise<Result<void>>;
  applyComparison: () => Promise<Result<void>>;
}) {
  const locale = useLanguage();
  const router = useRouter();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ ingredientId: number; supplierId: number; draft: Draft } | null>(null);
  const [focus, setFocus] = useState(0);

  async function act<T>(key: string, work: () => Promise<Result<T>>, then: (value: T) => void) {
    setBusy(key);
    setError(null);
    const result = await work().catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
    setBusy(null);
    if (!result.ok) return setError(result.error);
    then(result.value);
  }

  const biggest = [...q.orders].sort((a, b) => b.total - a.total)[0];
  const ups = q.priceChanges.filter((p) => p.change > 0).sort((a, b) => b.change - a.change);
  const downs = q.priceChanges.filter((p) => p.change < 0);
  const buyGap = q.buyList.total !== null && q.total !== null ? Math.round((q.total - q.buyList.total) * 100) / 100 : null;
  const last = q.items.length - 1;
  // Items with three or more quotes take the full width: they go first so the half-width cards pair up.
  const items = [...q.items].sort((a, b) => Number(b.options.length >= 3) - Number(a.options.length >= 3));

  // Tonight's orders already went out (review r5, R5-2): say so, and what a change here would still add.
  const stillToOrder = [...q.items.map((i) => i.item), ...q.unquoted.map((u) => u.item), ...q.later.map((x) => x.item)];
  const sentBanner = q.sent && (
    <section className="card black quotes-sent" role="status">
      <h2 className="heading">
        {t(q.sent.orders.length === 1 ? "Tonight's order went out at {time}" : "Tonight's {count} orders went out at {time}", { count: q.sent.orders.length, time: timeOf(q.sent.at, locale) })}
      </h2>
      <p className="on-black-muted">
        {stillToOrder.length
          ? t("A change here adds only what those orders do not cover: {items}, as an add-on order. Nothing is ordered twice.", { items: stillToOrder.join(", ") })
          : t("They cover everything tonight needs: a change here orders nothing more. If a sent order must change, tell the Supplier yourself.")}
      </p>
      <Link href="/owner/orders" className="btn inverse sm" style={{ width: "fit-content" }}>{t("Track orders")} <Icon name="right" /></Link>
    </section>
  );

  if (!q.items.length && !q.unquoted.length && !q.contract.length && !q.held.length && !q.later.length) {
    if (sentBanner) return sentBanner;
    return (
      <section className="card">
        <h2 className="heading">{t("Nothing to compare tonight")}</h2>
        <p className="body-text" style={{ marginTop: 6 }}>{t("Stock covers tomorrow, so there is nothing to buy. Import today's sales on Today first: what sold today is not in stock any more.")}</p>
        <Link href="/owner" className="btn sm quotes-outline" style={{ marginTop: 12, width: "fit-content" }}>{t("Today")} <Icon name="right" /></Link>
      </section>
    );
  }

  return (
    <>
      {sentBanner}
      <section className="quotes-summary" aria-label={t("Recommended")}>
        <div>
          <span className="caption">{t("Recommended")}</span>
          <b className="quotes-big num">{q.total === null ? t("price unknown") : rm(q.total)}</b>
          <span className="caption">
            {t(q.orderCount === 1 ? "{count} order" : "{count} orders", { count: q.orderCount })} · {q.arrivesBy <= q.deliverOn ? t("all arrive {date}", { date: dayWeek(q.deliverOn, locale) }) : t("the last arrives {date}", { date: dayWeek(q.arrivesBy, locale) })}
          </span>
        </div>
        <div>
          <span className="caption">{t("Saved by combining · vs each item at its cheapest quote today")}</span>
          <b className="quotes-key num">{rm(q.savedByCombining)}</b>
          <span className="caption">
            {q.moved.length
              ? q.moved.map((m) => t("{item} joins {to}'s order", { item: m.item, to: m.to })).join("; ") + (biggest?.freeDelivery || biggest?.deliveryFee === 0 ? t("; delivery stays free") : "")
              : t("each item from its cheapest quote")}
          </span>
        </div>
        <div>
          <span className="caption">{q.pricedOn ? t("Price changes since {date} · not savings", { date: dayShort(q.pricedOn, locale) }) : t("Price changes · not savings")}</span>
          <b className="quotes-key">
            {ups.length ? t("{item} up: {amount} more", { item: ups[0]!.item, amount: rm(ups[0]!.change) }) : t("No price went up")}
          </b>
          <span className="caption">
            {downs.map((d) => t("{item} from {supplier} {amount} less than {last}'s {date} price", { item: d.item, supplier: d.supplier, amount: rm(-d.change), last: d.lastSupplier, date: q.pricedOn ? dayShort(q.pricedOn, locale) : "" })).join("; ")}
          </span>
        </div>
      </section>
      {q.applied && q.total !== null && (
        <p className="caption quotes-buy-gap">{t("Tonight's orders already use this comparison: {total}.", { total: rm(q.total) })}</p>
      )}
      {q.held.map((h) => (
        <section key={h.item} className="card amber quotes-line" role="status">
          <span className="body-text">
            <b>{h.item}</b> · {t(h.kind === "over_limit" ? "not ordered: over your limit" : h.kind === "late" ? "not ordered: no quote arrives in time" : h.kind === "fee_unknown" ? "not ordered: the delivery fee is not known" : "not ordered")}
            {h.anyway ? "" : ` · ${explain(locale, h.reason)}`}
          </span>
          {h.anyway && (
            <button type="button" className="btn sm quotes-outline" disabled={busy !== null}
              onClick={() => act(`anyway:${h.ingredientId}`, () => chooseSupplier(h.ingredientId, h.anyway!.supplierId), () => router.refresh())}>
              {t("Order anyway from {supplier} at {price} (over your {limit} limit)", { supplier: h.anyway.supplier, price: rm(h.anyway.unitPrice), limit: rm(h.anyway.limit) })}
            </button>
          )}
        </section>
      ))}
      {q.later.map((x) => {
        // Agreed for a later day than needed (review r5, R5-1): ordered for that day, and the on-time choice stays.
        const onTime = q.items.find((i) => i.ingredientId === x.ingredientId)?.options
          .filter((o) => o.excluded === null && !o.overLimit && o.source !== "sample" && o.arrivesOn <= x.neededBy)
          .sort((a, b) => a.total - b.total)[0];
        return (
          <section key={`later-${x.item}`} className="card amber quotes-line" role="status" aria-label={t("Later delivery")}>
            <span className="body-text">
              <b>{x.item}</b> · {t("{quantity} from {supplier} at {price}, delivery {date} as agreed: {days} days after it is needed ({needed}). It goes on an order of its own.", {
                quantity: `${amount(x.quantity, x.unit)} ${x.unit}`, supplier: x.supplier, price: rm(x.unitPrice), date: dayWeek(x.arrivesOn, locale), days: x.daysLate, needed: dayWeek(x.neededBy, locale),
              })}
            </span>
            {onTime && (
              <button type="button" className="btn sm quotes-outline" disabled={busy !== null}
                onClick={() => act(`ontime:${x.ingredientId}`, () => chooseSupplier(x.ingredientId, onTime.supplierId), () => router.refresh())}>
                {t("Order on time instead: {supplier} at {price} (arrives {date})", { supplier: onTime.supplier, price: rm(onTime.unitPrice), date: dayWeek(onTime.arrivesOn, locale) })}
              </button>
            )}
          </section>
        );
      })}
      {!q.applied && buyGap !== null && q.held.length > 0 && (
        <p className="caption quotes-buy-gap">
          {t("Today's quotes come to {quotes} without {items}, which is not ordered: compare with the Buy list ({buy}) once it is.", { quotes: rm(q.total!), items: q.held.map((h) => h.item).join(", "), buy: rm(q.buyList.total!) })}
        </p>
      )}
      {!q.applied && buyGap !== null && q.held.length === 0 && (
        <p className="caption quotes-buy-gap">
          {t("The Buy list came to {buy} at the prices on record ({date}); today's quotes come to {quotes}", { buy: rm(q.buyList.total!), date: q.buyList.pricedOn ? dayShort(q.buyList.pricedOn, locale) : "", quotes: rm(q.total!) })}
          {" "}({buyGap === 0 ? t("the same") : buyGap > 0 ? t("{amount} more", { amount: rm(buyGap) }) : t("{amount} less", { amount: rm(-buyGap) })}).
        </p>
      )}

      <nav className="quotes-tools" aria-label={t("Quotes tools")}>
        <Link href="/owner/quotes/limits" className="text-link">{t("Your limits")} <Icon name="right" size={14} /></Link>
        <Link href="/owner/needs-you" className="text-link">{t("Needs you")}{q.needsYou ? ` · ${q.needsYou}` : ""} <Icon name="right" size={14} /></Link>
      </nav>

      {q.orders.filter((o) => o.overLimit).map((o) => (
        <section key={`limit-${o.supplier}`} className="card amber quotes-line" role="status">
          <span className="body-text">
            {t("{supplier}'s order ({total}) is over your limit of {max} for one order: you decide.", { supplier: o.supplier, total: rm(o.total), max: q.maxOrderTotal === null ? "" : rm(q.maxOrderTotal) })}
          </span>
          <Link href="/owner/quotes/limits" className="text-link">{t("Change your limits")} <Icon name="right" size={14} /></Link>
        </section>
      ))}

      {biggest && biggest.items.length > 1 && (
        <section className="card black quotes-headline">
          <div>
            <h2 className="heading">{biggest.freeDelivery || biggest.deliveryFee === 0 ? t("{supplier} · one order, free delivery", { supplier: biggest.supplier }) : t("{supplier} · one order, one delivery fee", { supplier: biggest.supplier })}</h2>
            <p className="body-text">
              {t("{items} come to {total}", { items: biggest.items.map((i) => i.item).join(", "), total: rm(biggest.goods) })}
              {biggest.freeDelivery && biggest.freeDeliveryFrom !== null ? t("; {supplier} delivers free on orders of {from} or more.", { supplier: biggest.supplier, from: rm(biggest.freeDeliveryFrom) }) : "."}
              {biggest.discount > 0 && ` ${t("Combined-order discount: −{amount}, so the order comes to {total}. Every line keeps {supplier}'s own price.", { amount: rm(biggest.discount), total: rm(biggest.total), supplier: biggest.supplier })}`}
              {q.moved.filter((m) => m.to === biggest.supplier).map((m) => {
                const item = q.items.find((i) => i.item === m.item);
                const here = item?.options.find((o) => o.inOrder)?.orderGoods;
                const there = item?.options.find((o) => o.supplier === m.from)?.total;
                return here != null && there != null ? " " + t("{item} moves from {from}: {here} in this order against {there}.", { item: m.item, from: m.from, here: rm(here), there: rm(there) }) : "";
              })}
            </p>
          </div>
          <span className="chip quotes-gold num">{rm(biggest.total)}</span>
        </section>
      )}

      {q.orders.filter((o) => o.ask).map((o) => (
        <OrderAskCard key={`ask-${o.supplier}`} order={o} ask={o.ask!} busy={busy}
          onDraft={() => act(`ask-order:${o.supplierId}`, () => draftOrderAsk(o.supplierId), () => router.refresh())}
          onSent={() => act(`ask-sent:${o.supplierId}`, () => markOrderAskSent(o.supplierId), () => router.refresh())}
          onAnswer={(text, fee, total) => act(`ask-answer:${o.supplierId}`, () => answerOrderAsk(o.supplierId, text, fee, total), () => router.refresh())}
          onReenter={() => act(`ask-reenter:${o.supplierId}`, () => reenterOrderAsk(o.supplierId), () => router.refresh())}
          onAccept={(confirmed) => act(`ask-accept:${o.supplierId}`, () => acceptOrderAskAsOwner(o.supplierId, confirmed), () => router.refresh())}
          onDecline={() => act(`ask-decline:${o.supplierId}`, () => declineOrderAsk(o.supplierId), () => router.refresh())} />
      ))}

      <div className="quotes-items">
        {items.map((item, index) => (
          <ItemCard
            key={item.ingredientId}
            item={item}
            hiddenOnPhone={index !== focus}
            order={q.orders.find((o) => o.items.some((i) => i.item === item.item)) ?? null}
            busy={busy}
            onDraft={(supplierId) => act(`draft:${item.ingredientId}`, () => draftCounterOffer(item.ingredientId, supplierId), ({ id }) => router.push(`/owner/quotes/${id}`))}
            onChoose={(supplierId) => act(`choose:${item.ingredientId}`, () => chooseSupplier(item.ingredientId, supplierId), () => router.refresh())}
            kept={q.unquoted.find((u) => u.ingredientId === item.ingredientId && u.dearerQuotes) ?? null}
          />
        ))}
      </div>

      {q.unquoted.map((u) => (
        <section key={u.item} className="card quotes-line" aria-label={u.item}>
          <div className="quotes-line-main">
            <span className="product-label"><ProductPhoto name={u.item} /><b>{u.item} · {amount(u.quantity, u.unit)} {u.unit}</b></span>
            <span className="caption">{t(u.dearerQuotes ? "every quote is dearer than the price on record" : "no quote yet")}</span>
          </div>
          <div className="quotes-line-side">
            <span className="caption">
              {u.total === null
                ? t("stays with {supplier}; no price on record", { supplier: u.supplier })
                : t("stays with {supplier} at the price on record · {quantity} × {price} = {total}", { supplier: u.supplier, quantity: amount(u.quantity, u.unit), price: rm(u.unitPrice!), total: rm(u.total) })}
            </span>
            {u.asked.length > 0 ? (
              <>
                <span className="caption">{t("Asked {suppliers}", { suppliers: u.asked.join(", ") })}</span>
                <Link href={`/owner/quotes/add/${u.ingredientId}?supplier=${u.askSuppliers.find((s) => s.name === u.asked.at(-1))?.supplierId ?? ""}`} className="btn sm primary quotes-act">
                  {t("Paste their quote")} <Icon name="right" />
                </Link>
              </>
            ) : u.askSuppliers[0] && (
              <button type="button" className="btn sm quotes-outline" disabled={busy !== null}
                onClick={() => act(`ask:${u.ingredientId}`, () => askForQuote(u.ingredientId, u.askSuppliers[0]!.supplierId), (draft) => setAsking({ ingredientId: u.ingredientId, supplierId: u.askSuppliers[0]!.supplierId, draft }))}>
                ✦ {t("Ask {supplier} for a quote", { supplier: u.askSuppliers[0].name })}
              </button>
            )}
            {u.asked.length === 0 && <Link href={`/owner/quotes/add/${u.ingredientId}`} className="text-link">{t("Add a quote")}</Link>}
          </div>
          {asking?.ingredientId === u.ingredientId && (
            <div className="quotes-draft">
              <p className="caption">{t("Drafted by Stockvia · you send it from your WhatsApp")}{asking.draft.demo ? ` · ${t("Demo store: the number is made up, so nothing opens.")}` : ""}</p>
              <p className="msg-full">{asking.draft.text}</p>
              <div className="quotes-btns">
                {!asking.draft.demo && <a className="btn sm" href={asking.draft.link} target="_blank" rel="noopener noreferrer">{t("Open it in WhatsApp")}</a>}
                <button type="button" className="btn sm primary" disabled={busy !== null}
                  onClick={() => act("asked", () => markQuoteRequestSent(asking.ingredientId, asking.supplierId), () => { setAsking(null); router.refresh(); })}>
                  <Icon name="check" /> {t("Mark as sent")}
                </button>
                <button type="button" className="btn sm quiet" onClick={() => setAsking(null)}>{t("Not now")}</button>
              </div>
            </div>
          )}
        </section>
      ))}


      {q.contract.map((c) => (
        <section key={c.item} className="card quotes-line" aria-label={c.item}>
          <span className="product-label"><ProductPhoto name={c.item} /><b>{c.item} · {amount(c.quantity, "pcs")} pcs · {c.supplier}</b></span>
          <span className="caption">
            {t("Contract price: never negotiated")} · {c.total === null ? t("no price on record") : `${amount(c.quantity, "pcs")} × ${rm(c.unitPrice!)} = ${rm(c.total)}`} · {t("arrives {date} ({days}-day lead time)", { date: dayWeek(c.arrivesOn, locale), days: c.leadDays })}
          </span>
        </section>
      ))}

      <div className="footer quotes-footer">
        <p className="caption">{t("Only quotes still valid today and arriving by {date} are recommended. Amounts are for the whole quantity.", { date: dayWeek(q.deliverOn, locale) })}</p>
        {error && <p className="caption red-ink" role="alert">{explain(locale, error)}</p>}
        {focus < last && (
          <button type="button" className="btn primary phone-only" onClick={() => { setFocus(focus + 1); window.scrollTo({ top: 0 }); }}>
            {t("Next item · {item}", { item: items[focus + 1]!.item })} <Icon name="right" />
          </button>
        )}
        <button type="button" className={`btn primary${focus < last ? " desktop-only" : ""}`} disabled={busy !== null}
          onClick={() => act("use", applyComparison, () => router.push("/owner/messages"))}>
          {busy === "use" ? t("Saving…") : t("Next · messages")} <Icon name="right" />
        </button>
      </div>
    </>
  );
}

function ItemCard({ item, order, hiddenOnPhone, busy, onDraft, onChoose, kept }: {
  kept: Quotes["unquoted"][number] | null;
  item: QuoteItem;
  order: Quotes["orders"][number] | null;
  hiddenOnPhone: boolean;
  busy: string | null;
  onDraft: (supplierId: number) => void;
  onChoose: (supplierId: number | null) => void;
}) {
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const wide = item.options.length >= 3;
  const quotesCount = item.options.length;
  return (
    <section className={`card quote-item${wide ? " wide" : ""}${hiddenOnPhone ? " phone-hidden" : ""}`} aria-label={item.item}>
      <div className="card-head">
        <h2 className="heading product-label"><ProductPhoto name={item.item} /><span>{item.item}</span></h2>
        <span className="caption">
          {wide ? t("Need {quantity} by {date}", { quantity: `${amount(item.quantity, item.unit)} ${item.unit}`, date: dayWeek(item.neededBy, locale) }) : `${amount(item.quantity, item.unit)} ${item.unit}`} · {t(quotesCount === 1 ? "{count} quote" : "{count} quotes", { count: quotesCount })}
        </span>
      </div>
      {kept && kept.total !== null && (
        <p className="quotes-why">
          {t("Bought from {supplier} at the price on record, {quantity} × {price} = {total}: every quote here is dearer.", {
            supplier: kept.supplier, quantity: `${amount(kept.quantity, kept.unit)}`, price: rm(kept.unitPrice!), total: rm(kept.total),
          })}
        </p>
      )}
      <ul className="quote-options" aria-label={t("Choose the Supplier for {item}", { item: item.item })}>
        {item.options.map((o) => <OptionRow key={o.supplier} o={o} item={item} order={order} disabled={busy !== null} onChoose={onChoose} />)}
      </ul>
      <div className="quotes-btns quote-item-tools">
        {item.chosenByYou && (
          <>
            <span className="tag gold">{t("Your choice")}</span>
            <button type="button" className="btn sm quiet link-btn" disabled={busy !== null} onClick={() => onChoose(null)}>{t("Back to the recommendation")}</button>
          </>
        )}
        <Link href={`/owner/quotes/add/${item.ingredientId}`} className="text-link">{t("Add a quote")}</Link>
      </div>
      {item.limit === null && !item.thread && (
        <p className="quotes-why">
          {t("No limit set for {item}: the assistant never negotiates it.", { item: item.item })}{" "}
          <Link href="/owner/quotes/limits" className="text-link inline">{t("Set a limit")}</Link>
        </p>
      )}

      {item.room && (
        <>
          <p className="quotes-why">
            <b>{t("Room to negotiate.")}</b>{" "}
            {t("{offer} is within your limit ({max}{sell}) but above the best recent price for the same {quantity}, {target} from {supplier} ({source} {date}){late}. The assistant may counter once: {counter}.", {
              offer: rm(item.room.offer),
              max: rm(item.room.maxUnitPrice),
              sell: item.room.sellingPrice === null ? "" : t(", you sell at {price}", { price: rm(item.room.sellingPrice) }),
              quantity: `${amount(item.quantity, item.unit)} ${item.unit}`,
              target: rm(item.room.target.unitPrice),
              supplier: item.room.target.supplier,
              source: t(item.room.target.source === "reply" ? "reply" : "price list"),
              date: dayShort(item.room.target.quotedOn, locale),
              late: item.room.target.arrivesOn && item.room.target.arrivesOn > item.neededBy ? t(", which only arrives {date}", { date: dayWeek(item.room.target.arrivesOn, locale) }) : "",
              counter: rm(item.room.counter),
            })}
          </p>
          <button type="button" className="btn primary quotes-act" disabled={busy !== null} onClick={() => onDraft(item.room!.supplierId)}>
            ✦ {busy === `draft:${item.ingredientId}` ? t("Drafting…") : t("Draft the counter-offer")}
          </button>
        </>
      )}
      {item.overLimit && (
        <p className="quotes-why">{t("{offer} is over your limit of {max}: the assistant does not negotiate it; you decide.", { offer: rm(item.overLimit.offer), max: rm(item.overLimit.maxUnitPrice) })}</p>
      )}
      {item.thread && (
        <div className="quotes-why quotes-thread">
          <span>{threadLine(item.thread, t)}</span>
          <Link href={`/owner/quotes/${item.thread.id}`} className="text-link">{t("Open the negotiation")} <Icon name="right" size={16} /></Link>
        </div>
      )}
      {item.samples.length > 0 && (
        <p className="quotes-why">{t("Sample quotes ({suppliers}) show how a late or minimum-order offer is handled; they are never used to negotiate.", { suppliers: item.samples.join(", ") })}</p>
      )}
    </section>
  );
}

function threadLine(th: NonNullable<QuoteItem["thread"]>, t: (key: string, values?: Record<string, string | number>) => string) {
  switch (th.status) {
    case "countered":
      return th.sent ? t("Counter-offer {price} sent to {supplier} · waiting for their reply", { price: rm(th.counterOffer), supplier: th.supplier }) : t("Counter-offer {price} drafted · send it to {supplier}", { price: rm(th.counterOffer), supplier: th.supplier });
    case "ready":
      return t("{supplier} offers {price} · waiting for your OK", { supplier: th.supplier, price: rm(th.proposedPrice!) });
    case "accepted":
      return t("Agreed with {supplier}: {price}", { supplier: th.supplier, price: rm(th.agreedPrice!) });
    case "owner":
      return t("Handed to you: {supplier}'s reply needs your decision", { supplier: th.supplier });
    default:
      return t("Closed: no deal with {supplier}", { supplier: th.supplier });
  }
}

function OptionRow({ o, item, order, disabled, onChoose }: {
  o: QuoteOption;
  item: QuoteItem;
  order: Quotes["orders"][number] | null;
  disabled: boolean;
  onChoose: (supplierId: number) => void;
}) {
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const q = `${amount(o.quantity, item.unit)} × ${rm(o.unitPrice)}`;
  const out = o.excluded !== null || o.overLimit;
  const onRecord = item.onRecord && item.onRecord.supplier === o.supplier && o.inOrder && item.onRecord.unitPrice !== o.unitPrice ? item.onRecord : null;
  let formula: string;
  if (o.inOrder && o.orderGoods !== null) {
    formula = `${q} = ${rm(o.orderGoods)}` + (order?.freeDelivery || order?.deliveryFee === 0
      ? (o.aloneFee ? ` · ${t("free delivery with the whole order (alone: + {fee})", { fee: rm(o.aloneFee) })}` : ` · ${t("free delivery")}`)
      : ` · ${t("one delivery fee for the whole order")}`);
  } else {
    formula = q + (o.freeAlone ? ` · ${t("free delivery")}` : o.deliveryFee !== null ? ` · ${t("delivery {fee}", { fee: rm(o.deliveryFee) })}` : "");
  }
  const when = o.excluded === "late"
    ? t("{date}: after it is needed", { date: dayWeek(o.arrivesOn, locale) })
    : o.excluded === "expired" ? t("expired {date}", { date: dayShort(o.validUntil, locale) })
    : o.excluded === "fee_unknown" ? t("delivery fee not known")
    : dayWeek(o.arrivesOn, locale);
  // A usable quote not in the order can be chosen: the whole order is compared again around it.
  const choosable = !o.inOrder && !out;
  const Row = choosable ? "button" : "div";
  return (
    <li>
      <Row
        {...(choosable ? { type: "button" as const, onClick: () => onChoose(o.supplierId), disabled, "aria-label": t("Buy {item} from {supplier}", { item: item.item, supplier: o.supplier }) } : {})}
        className={`quote-option${o.inOrder ? " best" : ""}${out ? " out" : ""}${choosable ? " choosable" : ""}`}
        role={choosable ? undefined : "group"}
      >
      <span className={`quote-radio${o.inOrder ? " on" : ""}`} aria-hidden="true" />
      <div className="quote-who">
        <b>{o.supplier}</b>
        <span className="quote-tags">
          {o.inOrder && <span className="tag navy">{t(item.chosenByYou ? "In your order" : "In the recommended order")}</span>}
          {onRecord && <span className="tag plain">{t(o.unitPrice > onRecord.unitPrice ? "up from {price}" : "down from {price}", { price: rm(onRecord.unitPrice) })}</span>}
          {o.source === "sample" && <span className="tag sample">{t("SAMPLE quote")}</span>}
          <span className="tag line">
            {o.source === "sample"
              ? t("quoted {date} · valid to {until}", { date: dayShort(o.quotedOn, locale), until: dayShort(o.validUntil, locale) })
              : t(o.source === "reply" ? "reply · {date} · valid to {until}" : "price list · {date} · valid to {until}", { date: dayShort(o.quotedOn, locale), until: dayShort(o.validUntil, locale) })}
          </span>
        </span>
      </div>
      <span className="quote-formula">
        {formula}
        {o.mustBuyMinimum && <> · <b className="warn">{t("must buy {quantity} (minimum order)", { quantity: `${amount(o.quantity, item.unit)} ${item.unit}` })}</b></>}
        {o.overLimit && <> · <b className="warn">{t("over your limit")}</b></>}
      </span>
      <span className={`quote-when${o.excluded ? " warn" : ""}`}>{when}</span>
      <b className="quote-total num">{rm(o.inOrder && o.orderGoods !== null ? o.orderGoods : o.total)}</b>
      </Row>
    </li>
  );
}

/** Asking a Supplier about its whole order (free delivery or a discount), decided by code (Q39, N6). */
function OrderAskCard({ order, ask, busy, onDraft, onSent, onAnswer, onReenter, onAccept, onDecline }: {
  order: Quotes["orders"][number];
  ask: OrderAsk;
  busy: string | null;
  onDraft: () => void;
  onSent: () => void;
  onAnswer: (text: string, deliveryFee: number | null, total: number | null) => void;
  onReenter: () => void;
  onAccept: (confirmed: boolean) => void;
  onDecline: () => void;
}) {
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [text, setText] = useState("");
  const [free, setFree] = useState(false);
  const [total, setTotal] = useState("");
  const why = ask.kind === "discount"
    ? t("{supplier}'s order comes to {total} with free delivery: ask for a discount for the combined order.", { supplier: order.supplier, total: rm(order.total) })
    : ask.short !== null
      ? t("{supplier}'s order is {short} short of free delivery: ask them to deliver it free.", { supplier: order.supplier, short: rm(ask.short) })
      : t("{supplier} charges {fee} delivery on a {total} order: ask them to deliver it free.", { supplier: order.supplier, fee: rm(order.deliveryFee), total: rm(order.goods) });
  return (
    <section className="card quotes-ask" aria-label={t("Ask {supplier} about the whole order", { supplier: order.supplier })}>
      <div className="card-head">
        <h2 className="heading">{t(ask.kind === "discount" ? "Ask {supplier} for a discount" : "Ask {supplier} for free delivery", { supplier: order.supplier })}</h2>
        <span className={`tag ${ask.state === "agreed" ? "gold" : "line"}`}>
          {ask.state === "none" ? t("Decided by code") : ask.state === "drafted" ? t("Draft ready") : ask.state === "sent" ? t("Waiting for their reply")
            : ask.state === "agreed" ? t(ask.byOwner ? "Agreed by you" : "Agreed") : ask.state === "closed" ? t("No deal") : t("You decide")}
        </span>
      </div>
      {ask.state === "none" && (
        <>
          {ask.changed && <p className="quotes-why" role="status">{t("The order changed after {supplier} agreed: that deal no longer holds and its prices are gone. Ask again for this order.", { supplier: order.supplier })}</p>}
          <p className="body-text">{why}</p>
          <p className="caption">{t("The rule: ask when an order is RM 30 or less short of free delivery, or comes to RM 300 or more. A lower total within your order limit is taken; anything else comes to you.")}</p>
          <button type="button" className="btn sm quotes-outline" disabled={busy !== null} onClick={onDraft}>✦ {t("Draft the ask")}</button>
        </>
      )}
      {ask.state === "drafted" && ask.text && (
        <>
          <p className="msg-full">{ask.text}</p>
          <div className="quotes-btns">
            {ask.link && <span className="caption">{t("Drafted by Stockvia · you send it from your WhatsApp")}</span>}
            <button type="button" className="btn sm primary" disabled={busy !== null} onClick={onSent}><Icon name="check" /> {t("Mark as sent")}</button>
          </div>
        </>
      )}
      {ask.state === "sent" && (
        <form className="limit-form" onSubmit={(e) => {
          e.preventDefault();
          onAnswer(text, ask.kind === "free_delivery" ? (free ? 0 : null) : null, ask.kind === "discount" && total.trim() ? Number(total) : null);
        }}>
          <label className="caption">{t("Their reply")}
            <textarea className="msg-text" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Paste the WhatsApp message here")} />
          </label>
          {ask.kind === "discount" ? (
            <label className="caption">{t("The new total they offer for the whole order (RM), empty if none")}
              <input className="field" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
            </label>
          ) : (
            <label className="caption check-line"><input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} /> {t("They deliver this order free")}</label>
          )}
          <button type="submit" className="btn sm primary" disabled={busy !== null || !text.trim()}>{t("Save their answer")}</button>
        </form>
      )}
      {(ask.state === "agreed" || ask.state === "owner" || ask.state === "closed") && (
        <>
          {ask.reply && <div className="thread-msg"><p className="thread-who">{order.supplier}</p><p className="thread-text">{ask.reply}</p></div>}
          <p className="thread-rule">
            {ask.state === "agreed"
              ? ask.kind === "discount"
                ? t(ask.byOwner ? "You agreed {total} for this order (was {was}). The order message confirms it." : "Taken: {total} for this order (was {was}). The order message confirms it.", { total: rm(order.total), was: rm(ask.askedTotal ?? order.total) })
                : t(ask.byOwner ? "You agreed free delivery for this order. The order message confirms it." : "Taken: free delivery for this order. The order message confirms it.")
              : ask.state === "closed"
                ? t(ask.kind === "discount" ? "No discount: the order stays at the comparison's prices, {total}." : "No free delivery: the order keeps its delivery fee, {total}.", { total: rm(order.total) })
                // The reason is its own sentence; the tag already says "You decide" (review r4, B3: no doubled colon).
                : t("{reason}.", { reason: explain(locale, ask.reason ?? "") })}
          </p>
          {ask.state === "owner" && (
            <HeldAskActions ask={ask} busy={busy !== null} onReenter={onReenter} onAccept={onAccept} onDecline={onDecline} />
          )}
        </>
      )}
    </section>
  );
}
