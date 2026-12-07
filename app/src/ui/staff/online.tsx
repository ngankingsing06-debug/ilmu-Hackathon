import Link from "next/link";
import type { StaffOrder } from "../../packages/customer-shop/index";
import { translate, type Locale } from "../locale";
import { clockOf, dayOf, rm, timeOf } from "../shop/format";
import { CopyText } from "./copy-text";

type Act = (form: FormData) => Promise<void>;
type T = (text: string, values?: Record<string, string | number>) => string;

const CALL_WORDS = { first_order: "First delivery to this phone number", not_home_before: "Nobody was home last time", large_order: "A large order" } as const;
const TENDER_WORDS = { cash: "Cash", duitnow_at_counter: "DuitNow", card_at_counter: "Card", duitnow_at_door: "DuitNow", online: "Online" } as const;

/**
 * The amount to collect from the customer: the ONLY money a Staff screen may show (grilling-log Q47,
 * DESIGN.md §2). Every "RM" on a Staff screen sits inside an element marked `data-collect`; a test renders
 * these screens and fails on any other.
 */
export function Collect({ order, t }: { order: StaffOrder; t: T }) {
  return (
    <span className="collect" data-collect="">
      {t(order.kind === "pickup" ? "Collect {amount} at the counter" : "Collect {amount}", { amount: rm(order.collect) })}
      {order.collectDelivery > 0 ? ` (${t("{amount} of it is delivery", { amount: rm(order.collectDelivery) })})` : ""}
    </span>
  );
}

function Tap({ act, order, event, label, className = "btn", fields = {}, back }: { act: Act; order: string; event: string; label: string; className?: string; fields?: Record<string, string>; back?: string }) {
  return (
    <form action={act}>
      <input type="hidden" name="order" value={order} />
      <input type="hidden" name="event" value={event} />
      {back && <input type="hidden" name="back" value={back} />}
      {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <button type="submit" className={className}>{label}</button>
    </form>
  );
}

const units = (order: StaffOrder) => order.lines.reduce((n, l) => n + l.quantity, 0);

/** "Lalamove motorcycle · book the rider when packed" / "J&T Express · book it in EasyParcel's app when packed". */
function carrierLine(order: StaffOrder, t: T): string {
  const d = order.delivery;
  if (!d) return "";
  const name = d.kind === "lalamove" ? t(d.service === "CAR" ? "Lalamove car" : "Lalamove motorcycle") : d.service;
  if (order.status === "packed" && d.kind === "lalamove") {
    return `${name} · ${t(order.riderBooked ? "rider booked" : order.riderHeld ? "the Owner is asked: Lalamove asks more than quoted" : "book the rider in Lalamove's app")}`;
  }
  return `${name} · ${t(d.kind === "lalamove" ? "book the rider when packed" : "book it in EasyParcel's app when packed")}`;
}
const itemsLine = (order: StaffOrder) => order.lines.map((l) => `${l.name} × ${l.quantity}`).join(", ");
const posKeys = (order: StaffOrder) => [...new Set(order.lines.flatMap((l) => (l.posKey ? [l.posKey] : [])))];

function Lines({ order, t }: { order: StaffOrder; t: T }) {
  return (
    <ul className="card white list online-lines">
      {order.lines.map((l, i) => (
        <li key={i} className="row-item">
          <span className="online-tick" aria-hidden="true" />
          <span>{l.name} × {l.quantity}{l.posKey && <span className="caption" style={{ display: "block" }}>{t("In a set · POS key {key}", { key: l.posKey })}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

/** The Online tab's list (pic/stockvia-shop-2-backoffice.png, 5): what to do now, oldest first. */
export function OnlineList({ locale, orders, now }: { locale: Locale; orders: StaffOrder[]; now: string }) {
  const t: T = (text, values) => translate(locale, text, values);
  const at = new Date(now);
  // Q57: a pickup paid online is still a pickup to set aside and hand over (nothing to collect).
  const pickups = orders.filter((o) => o.kind === "pickup" && (o.status === "awaiting_payment_at_pickup" || o.status === "paid"));
  const doors = orders.filter((o) => o.kind === "door" && (o.status === "awaiting_payment_at_door" || o.status === "on_run" || (o.status === "handed_over" && !o.rungUpAt)));
  const back = orders.filter((o) => o.putBack);
  // Paid online (ticket 12): to pack, then to hand to the rider or the courier. Nothing to collect, so no amount.
  const paid = orders.filter((o) => o.kind === "delivery" && (o.status === "paid" || o.status === "packed"));
  return (
    <>
      <p className="caption">{t("Pickup orders and the shop's own deliveries. Updated {time}. New orders also arrive as a push on this phone (no customer details in it).", { time: timeOf(now, locale) })}</p>
      {orders.length === 0 && <p className="card white">{t("No online orders to work on right now.")}</p>}
      {paid.map((o) => (
        <section key={o.orderNumber} className={`card white stack${o.status === "paid" ? " focus" : ""}`} aria-label={o.orderNumber}>
          <div className="card-head">
            <h2 className="heading">{o.orderNumber} · {t(units(o) === 1 ? "{count} item" : "{count} items", { count: units(o) })}</h2>
            <span className="chip solid">{t(o.status === "packed" ? "Packed ✓" : "Paid ✓")}</span>
          </div>
          <p className="caption">
            {carrierLine(o, t)}
            <span style={{ display: "block" }}>{itemsLine(o)}</span>
            {o.delivery?.chilled && <span style={{ display: "block" }}>{t("Chilled: insulated bag + ice pack")}</span>}
          </p>
          <Link href={`/staff/online/${o.orderNumber}`} className={o.status === "paid" ? "btn primary" : "btn"}>{t(o.status === "paid" ? "Pack this order" : o.delivery?.kind === "lalamove" ? "Hand to the rider" : "Hand to the courier")}</Link>
        </section>
      ))}
      {pickups.map((o) => (
        <section key={o.orderNumber} className="card white stack" aria-label={o.orderNumber}>
          <div className="card-head">
            <h2 className="heading">{o.orderNumber} · {t(units(o) === 1 ? "{count} item" : "{count} items", { count: units(o) })}</h2>
            <span className="chip line-chip">{t(o.tender === "online" ? "Paid online · pickup" : "Not paid · pickup")}</span>
          </div>
          <p className="caption">
            {o.contact ? t(o.tender === "online" ? "{name} picks up by {time} {day}: paid online, nothing to collect" : "{name} picks up by {time} {day} and pays at the counter", { name: o.contact.name, time: timeOf(o.holdUntil, locale), day: dayOf(o.holdUntil, at, locale) }) : ""}
            <span style={{ display: "block" }}>{itemsLine(o)}</span>
          </p>
          {o.shortNote && <p className="caption">{t("Marked short: {item}", { item: o.shortNote })}</p>}
          <p className="caption">{o.setAsideAt ? t("Set aside ✓ {time}", { time: timeOf(o.setAsideAt, locale) }) : t("Not set aside yet: a walk-in customer can still buy these")}</p>
          <Link href={`/staff/online/${o.orderNumber}`} className={o.setAsideAt ? "btn primary" : "btn"}>{t(o.setAsideAt ? "Customer is here" : "Set aside behind the counter")}</Link>
        </section>
      ))}
      {doors.length > 0 && (
        <section className="card white stack" aria-label={t("Delivery run")}>
          <div className="card-head">
            <h2 className="heading">{t("Delivery run")}</h2>
            <span className="chip line-chip">{t(doors.length === 1 ? "{count} stop" : "{count} stops", { count: doors.length })}</span>
          </div>
          <ul className="list">
            {doors.map((o) => (
              <li key={o.orderNumber} className="row-item">
                <Link href={o.status === "awaiting_payment_at_door" ? `/staff/online/${o.orderNumber}` : "/staff/online/run"} className="row-main">
                  <span className="row-name">
                    {o.orderNumber} · {o.slot ? `${dayOf(o.slot.date, at, locale)} ${clockOf(o.slot.starts, locale)}–${clockOf(o.slot.ends, locale)}` : ""}
                    <span className="caption" style={{ display: "block" }}>{itemsLine(o)}</span>
                  </span>
                  <span className="chip">
                    {t(o.status === "on_run" ? "On the run" : o.status === "handed_over" ? "Ring up" : o.needsCall && !o.calledAt ? "Call first" : o.setAsideAt ? "Packed" : "Pack")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/staff/online/run" className="btn primary">{t("Open the delivery run")}</Link>
        </section>
      )}
      {back.length > 0 && (
        <section className="card amber stack" aria-label={t("Put back on the shelf")}>
          <h2 className="heading">{t("Put back on the shelf")}</h2>
          {back.map((o) => (
            <p key={o.orderNumber} className="caption">
              <Link href={`/staff/online/${o.orderNumber}`} className="strong">{o.orderNumber}</Link> · {t(o.status === "refunded" ? "refunded" : o.reason === "no_show" ? "not collected" : o.reason === "not_home" ? "nobody was home" : "cancelled")} · {itemsLine(o)}
            </p>
          ))}
        </section>
      )}
    </>
  );
}

/**
 * One pickup order (pic/stockvia-shop-3-real-week.png, 12): set aside, then "customer is here": the amount to
 * collect, the pickup code to ask for, the ring-up tick with the real tender, Handed over, Something is short.
 */
export function PickupOrder({ locale, order, now, act }: { locale: Locale; order: StaffOrder; now: string; act: Act }) {
  const t: T = (text, values) => translate(locale, text, values);
  const at = new Date(now);
  const keys = posKeys(order);
  // Paid online before pickup (Q57): rung up as "Online" at handover, no tender to choose.
  const prepaid = order.tender === "online";
  if (order.putBack) return <PutBack locale={locale} order={order} act={act} />;
  return (
    <>
      <section className="card white stack online-order">
        <div className="card-head">
          <h2 className="heading">{order.contact?.name ?? order.orderNumber} · {t("by {time} {day}", { time: timeOf(order.holdUntil, locale), day: dayOf(order.holdUntil, at, locale) })}</h2>
          <span className="chip line-chip">{t(prepaid ? "Paid online" : "Not paid")}</span>
        </div>
        {prepaid ? <span className="strong">{t("Paid online: nothing to collect")}</span> : <Collect order={order} t={t} />}
        {keys.length > 0 && <p className="caption">{t("Ring the set up with POS key {keys}", { keys: keys.join(", ") })}</p>}
        <p className="caption">
          {order.setAsideAt ? t("Set aside ✓ {time}", { time: timeOf(order.setAsideAt, locale) }) : t("Not set aside yet.")}{" · "}
          {t("Ask for the pickup code: {code}", { code: order.pickupCode })}
          {order.contact && <span style={{ display: "block" }}>{t("Or the name and the last 3 digits of the phone: {name} · …{digits}", { name: order.contact.name, digits: order.contact.phone.slice(-3) })}</span>}
        </p>
      </section>
      <Lines order={order} t={t} />
      {!order.setAsideAt && <Tap act={act} order={order.orderNumber} event="set_aside" label={t("Set aside behind the counter")} className="btn primary" />}
      {order.setAsideAt && (
        <form action={act} className="card white stack">
          <input type="hidden" name="order" value={order.orderNumber} />
          <input type="hidden" name="event" value="hand_over" />
          {!prepaid && (
            <fieldset className="online-tender">
              <legend className="heading">{t("How did the customer pay?")}</legend>
              {(["cash", "duitnow_at_counter", "card_at_counter"] as const).map((tender) => (
                <label key={tender} className="chip-select line"><input type="radio" name="tender" value={tender} required /> {t(TENDER_WORDS[tender])}</label>
              ))}
            </fieldset>
          )}
          <label className="online-check">
            <input type="checkbox" name="rungUp" value="true" required />
            <span><span className="strong">{t(prepaid ? "Rung up in the POS as “Online”" : "Rung up in the POS with how the customer paid")}</span><span className="caption" style={{ display: "block" }}>{t("{order} in the POS note, so the sale is counted once", { order: order.orderNumber })}</span></span>
          </label>
          <button type="submit" className="btn primary">{t("Handed over")}</button>
        </form>
      )}
      <Short locale={locale} order={order} act={act} />
      <p className="card dashed caption">{t(prepaid
        ? "If the customer doesn't come, the hold ends at {time} {day} by itself; then put the items back on the shelf. The Owner refunds the payment."
        : "If the customer doesn't come, the hold ends at {time} {day} by itself; then put the items back on the shelf.", { time: timeOf(order.holdUntil, locale), day: dayOf(order.holdUntil, at, locale) })}</p>
    </>
  );
}

function Short({ locale, order, act }: { locale: Locale; order: StaffOrder; act: Act }) {
  const t: T = (text, values) => translate(locale, text, values);
  return (
    <form action={act} className="card white stack">
      <input type="hidden" name="order" value={order.orderNumber} />
      <input type="hidden" name="event" value="short" />
      <label className="caption" htmlFor={`short-${order.orderNumber}`}>{order.shortNote ? t("Marked short: {item}", { item: order.shortNote }) : t("An item is not on the shelf? The customer sees it at once.")}</label>
      <select id={`short-${order.orderNumber}`} name="item" className="field" defaultValue={order.shortNote ?? order.lines[0]?.name}>
        {[...new Set(order.lines.map((l) => l.name))].map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
      <button type="submit" className="btn">{t("Something is short")}</button>
    </form>
  );
}

function PutBack({ locale, order, act }: { locale: Locale; order: StaffOrder; act: Act }) {
  const t: T = (text, values) => translate(locale, text, values);
  return (
    <>
      <section className="card amber stack">
        <h2 className="heading">{t(order.status === "refunded" ? "This order was refunded" : order.reason === "no_show" ? "Not collected: the hold has ended" : order.reason === "not_home" ? "Nobody was home" : "This order was cancelled")}</h2>
        <p className="caption">{t(order.status === "refunded" && order.rungUpAt ? "Put these items back on the shelf, and refund its “Online” sale in the POS with the order number in the note." : "Put these items back on the shelf. Nothing is rung up in the POS for this order.")}</p>
      </section>
      <Lines order={order} t={t} />
      <Tap act={act} order={order.orderNumber} event="put_back" label={t("Back on the shelf")} className="btn primary" />
    </>
  );
}

/** A door order before the run: the one call for a first order, packing, something short. */
export function DoorOrder({ locale, order, now, act }: { locale: Locale; order: StaffOrder; now: string; act: Act }) {
  const t: T = (text, values) => translate(locale, text, values);
  const at = new Date(now);
  if (order.putBack) return <PutBack locale={locale} order={order} act={act} />;
  const slot = order.slot ? `${dayOf(order.slot.date, at, locale)} ${clockOf(order.slot.starts, locale)}–${clockOf(order.slot.ends, locale)}` : "";
  const waiting = order.status === "awaiting_payment_at_door";
  return (
    <>
      <section className="card white stack online-order">
        <div className="card-head">
          <h2 className="heading">{t("Delivery {slot}", { slot })}</h2>
          <span className="chip line-chip">{t("Pay at door")}</span>
        </div>
        <Collect order={order} t={t} />
        {posKeys(order).length > 0 && <p className="caption">{t("Ring the set up with POS key {keys}", { keys: posKeys(order).join(", ") })}</p>}
        {order.contact && (
          <p>
            <span className="strong">{order.contact.name} · <a href={`tel:+${order.contact.phone}`}>+{order.contact.phone}</a></span>
            <span className="caption" style={{ display: "block" }}>{order.contact.address}, {order.contact.postcode}{order.zone ? ` · ${order.zone}` : ""}</span>
            <span className="caption" style={{ display: "block" }}>{t("Hidden from Staff once the order is delivered or cancelled.")}</span>
          </p>
        )}
      </section>
      {order.needsCall && (
        <section className={`card stack ${order.calledAt ? "white" : "amber"}`}>
          <h2 className="heading">{t(order.calledAt ? "Called and confirmed ✓" : "Call the customer before the run")}</h2>
          <p className="caption">{t(order.callReason ? CALL_WORDS[order.callReason] : "Call the customer before the run")}{order.calledAt ? ` · ${timeOf(order.calledAt, locale)}` : ""}</p>
          {!order.calledAt && <Tap act={act} order={order.orderNumber} event="call_confirmed" label={t("I called: the order is confirmed")} className="btn primary" />}
        </section>
      )}
      <Lines order={order} t={t} />
      {waiting && !order.setAsideAt && <Tap act={act} order={order.orderNumber} event="set_aside" label={t("Packed for the run")} className="btn primary" />}
      {waiting && order.setAsideAt && <p className="caption">{t("Packed ✓ {time}", { time: timeOf(order.setAsideAt, locale) })} · <Link href="/staff/online/run">{t("Open the delivery run")}</Link></p>}
      {waiting && <Short locale={locale} order={order} act={act} />}
      {waiting && <Tap act={act} order={order.orderNumber} event="staff_cancel" label={t("Cancel this order: it cannot be filled, or the customer said no")} className="btn quiet" />}
    </>
  );
}

/**
 * The door delivery run (pic/stockvia-shop-4-purchasing.png, 22): stops in postcode order with the amount to
 * collect at each; Paid: cash, Paid: DuitNow, Not home; back at the shop each delivered order is rung up
 * with how it was paid, never a "Not home".
 */
export function DeliveryRun({ locale, orders, now, act }: { locale: Locale; orders: StaffOrder[]; now: string; act: Act }) {
  const t: T = (text, values) => translate(locale, text, values);
  const at = new Date(now);
  const byPostcode = (a: StaffOrder, b: StaffOrder) => (a.contact?.postcode ?? "").localeCompare(b.contact?.postcode ?? "") || a.orderNumber.localeCompare(b.orderNumber);
  const door = orders.filter((o) => o.kind === "door");
  const stops = door.filter((o) => o.status === "awaiting_payment_at_door" || o.status === "on_run").sort(byPostcode);
  const toRing = door.filter((o) => o.status === "handed_over" && !o.rungUpAt);
  const back = door.filter((o) => o.putBack);
  return (
    <>
      {stops.length === 0 && toRing.length === 0 && back.length === 0 && <p className="card white">{t("No deliveries to run right now.")}</p>}
      {stops.map((o, i) => (
        <section key={o.orderNumber} className="card white stack online-order" aria-label={o.orderNumber}>
          <div className="card-head">
            <h2 className="heading">{i + 1} · {o.orderNumber} · {t(units(o) === 1 ? "{count} item" : "{count} items", { count: units(o) })}</h2>
            <span className="chip line-chip">{t("Pay at door")}</span>
          </div>
          {o.contact && (
            <p className="caption">
              {o.contact.name} · {o.contact.address}, {o.contact.postcode} · <a href={`tel:+${o.contact.phone}`}>+{o.contact.phone}</a>
              <span style={{ display: "block" }}>{o.slot ? `${dayOf(o.slot.date, at, locale)} ${clockOf(o.slot.starts, locale)}–${clockOf(o.slot.ends, locale)}` : ""} · {itemsLine(o)}</span>
            </p>
          )}
          <Collect order={o} t={t} />
          {o.status === "awaiting_payment_at_door" ? (
            o.needsCall && !o.calledAt
              ? <Link href={`/staff/online/${o.orderNumber}`} className="btn">{t("Call the customer before the run")}</Link>
              : <Tap act={act} order={o.orderNumber} event="start_run" label={t(o.setAsideAt ? "Take it on the run" : "Packed · take it on the run")} className="btn primary" back="/staff/online/run" />
          ) : (
            <>
              <p className="caption">{t("Ask for the pickup code before handing over: {code}", { code: o.pickupCode })}</p>
              <div className="card-btns">
                <Tap act={act} order={o.orderNumber} event="paid" fields={{ tender: "cash" }} label={t("Paid: cash")} back="/staff/online/run" />
                <Tap act={act} order={o.orderNumber} event="paid" fields={{ tender: "duitnow_at_door" }} label={t("Paid: DuitNow")} back="/staff/online/run" />
              </div>
              <Tap act={act} order={o.orderNumber} event="not_home" label={t("Not home")} back="/staff/online/run" />
            </>
          )}
        </section>
      ))}
      {toRing.length > 0 && (
        <section className="card white stack" aria-label={t("Back at the shop: ring up each delivered order")}>
          <h2 className="heading">{t("Back at the shop: ring up each delivered order")}</h2>
          <p className="caption">{t("With how it was paid, plus the Delivery key; the order number in the note. Never for an order nobody was home for.")}</p>
          {toRing.map((o) => (
            <div key={o.orderNumber} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <p><span className="strong">{o.orderNumber} · {t(o.tender ? TENDER_WORDS[o.tender] : "Cash")}</span></p>
              <Collect order={o} t={t} />
              <Tap act={act} order={o.orderNumber} event="ring_up" label={t("Rung up in the POS: {order}", { order: o.orderNumber })} className="btn primary" back="/staff/online/run" />
            </div>
          ))}
        </section>
      )}
      {back.map((o) => (
        <section key={o.orderNumber} className="card amber stack" aria-label={o.orderNumber}>
          <h2 className="heading">{o.orderNumber} · {t("Nobody was home")}</h2>
          <p className="caption">{itemsLine(o)} · {t("Put these items back on the shelf. Nothing is rung up in the POS for this order.")}</p>
          <Tap act={act} order={o.orderNumber} event="put_back" label={t("Back on the shelf")} back="/staff/online/run" />
        </section>
      ))}
      <p className="card dashed caption">{t("DuitNow: see the customer's success screen. The Owner ticks each DuitNow stop in the bank app tonight.")}</p>
    </>
  );
}

/**
 * One order paid online (pic/stockvia-shop-2-backoffice.png, 6): the packing checklist (chilled items last, the
 * insulated bag), rung up in the POS as "Online" with the order number in the note, the rider's or courier's
 * details while the order is open, then handed over. No amount anywhere: the customer has paid.
 */
export function PaidOrder({ locale, order, act }: { locale: Locale; order: StaffOrder; act: Act }) {
  const t: T = (text, values) => translate(locale, text, values);
  if (order.putBack) return <PutBack locale={locale} order={order} act={act} />;
  const lalamove = order.delivery?.kind === "lalamove";
  const sorted = [...order.lines].sort((a, b) => Number(a.chilled) - Number(b.chilled));
  return (
    <>
      <p className="caption">{carrierLine(order, t)}</p>
      <ul className="card white list online-lines">
        {sorted.map((l, i) => (
          <li key={i} className="row-item">
            <span className="online-tick" aria-hidden="true" />
            <span>{l.name} × {l.quantity}{l.chilled && <span className="caption" style={{ display: "block" }}>{t("From the chiller, last")}</span>}</span>
          </li>
        ))}
        {order.delivery?.chilled && <li className="row-item"><span className="online-tick" aria-hidden="true" /><span>{t("Insulated bag + ice pack")}</span></li>}
      </ul>
      {order.contact && (
        <section className="card white stack">
          <p className="caption">{t(lalamove ? "For the rider" : "For the courier")}</p>
          <p className="strong">{order.contact.name} · <a href={`tel:+${order.contact.phone}`}>+{order.contact.phone}</a></p>
          <p className="caption">{order.contact.address}, {order.contact.postcode}</p>
          {!lalamove && order.contact.address && <CopyText text={`${order.contact.name}\n+${order.contact.phone}\n${order.contact.address}, ${order.contact.postcode}`} label={t("Copy address")} done={t("Copied ✓")} />}
          <p className="caption">{t("Hidden from Staff once the order is handed over.")}</p>
        </section>
      )}
      {order.status === "paid" && (
        <form action={act} className="card white stack">
          <input type="hidden" name="order" value={order.orderNumber} />
          <input type="hidden" name="event" value="pack" />
          <label className="online-check">
            <input type="checkbox" name="rungUp" value="true" required />
            <span><span className="strong">{t("Rung up in the POS as “Online”")}</span><span className="caption" style={{ display: "block" }}>{t("Type {order} in the POS note, so the sale is counted once", { order: order.orderNumber })}</span></span>
          </label>
          <button type="submit" className="btn primary">{t(lalamove ? "Packed · book rider" : "Packed")}</button>
          {lalamove && <p className="caption">{t("If the rider asks more than quoted, the Owner is asked.")}</p>}
        </form>
      )}
      {order.status === "packed" && (
        <form action={act} className="card white stack">
          <input type="hidden" name="order" value={order.orderNumber} />
          <input type="hidden" name="event" value="hand_to_carrier" />
          {lalamove
            ? <p className="caption">{t(order.riderBooked ? "Rider booked ✓: hand the bag over when the rider comes." : order.riderHeld ? "Lalamove asks more than the customer paid: the Owner decides before it is booked." : "Book the rider in Lalamove's app, then hand it over.")}</p>
            : (
              <label className="caption" htmlFor={`tracking-${order.orderNumber}`}>
                {t("Book it in EasyParcel's app and print the label, or write the tracking number from the courier's waybill.")}
                <input id={`tracking-${order.orderNumber}`} name="tracking" className="field" maxLength={60} placeholder={t("Tracking number")} />
              </label>
            )}
          <button type="submit" className="btn primary">{t(lalamove ? "Handed to the rider" : "Handed to the courier")}</button>
        </form>
      )}
      <Short locale={locale} order={order} act={act} />
    </>
  );
}
