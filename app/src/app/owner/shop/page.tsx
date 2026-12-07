import Link from "next/link";
import { explainShop, translate } from "../../../ui/locale";
import { PageHeader } from "../../../ui/page-header";
import { bandWords, clockOf, rm, timeOf, weekdayOf } from "../../../ui/shop/format";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { shopOnline } from "../../store";
import { OWNER_READY } from "../tabs";
import { saveShopDelivery, saveShopDetails, saveShopHours, setShopListed } from "./actions";
import "../../shop/shop.css";

export const dynamic = "force-dynamic";

const SAVED_WORDS = { details: "Shop details saved.", hours: "Opening hours saved.", delivery: "Delivery area and slot saved.", items: "Items on the page updated." } as const;
const STATUS_WORDS = {
  awaiting_payment_at_pickup: "Waiting for pickup", awaiting_payment_at_door: "Waiting for the run", on_run: "On the run", handed_over: "Delivered", picked_up: "Collected",
  not_home: "Nobody was home", cancelled: "Cancelled",
} as const;

/**
 * The Owner's settings for the customer shop page (ticket real-shop/11): the seller's details shown on every
 * page, opening hours (they decide how long a pickup is held), the shop's own delivery area, fee and slot,
 * which items are on the page, and the latest orders. Set once on setup day.
 */
export default async function OwnerShopPage({ searchParams }: { searchParams: Promise<{ problem?: string; saved?: string }> }) {
  await requireRole("owner");
  const [query, locale, online] = await Promise.all([searchParams, currentLanguage(), shopOnline()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!online) {
    return (
      <main>
        <PageHeader title="Shop page" back="/owner/workspace" />
        <div className="page"><p className="caption">{t("The shop page is in the real shop.")}</p></div>
        <TabBar role="owner" active="/owner/shop" ready={OWNER_READY} />
      </main>
    );
  }
  const page = await online.owner().page();
  const s = page.settings;
  const hours = new Map(s.hours.map((h) => [h.weekday, h]));
  const slot = s.slots[0];
  const slotDays = new Set(s.slots.map((x) => x.weekday));
  const saved = query.saved && query.saved in SAVED_WORDS ? SAVED_WORDS[query.saved as keyof typeof SAVED_WORDS] : null;
  const taking = s.hours.length > 0 && page.products.some((p) => p.orderable);
  const week = [1, 2, 3, 4, 5, 6, 0];

  return (
    <main>
      <PageHeader title="Shop page" subtitle={t("What customers see, and how they can order")} back="/owner/workspace" />
      <div className="page">
        {query.problem && <p className="card amber" role="alert">{explainShop(locale, query.problem)}</p>}
        {saved && <p className="card white" role="status">{t(saved)}</p>}

        <section className="card white stack">
          <div className="card-head">
            <h2 className="heading">{t(taking ? "Taking orders" : "Not taking orders yet")}</h2>
            <span className="chip">{t("Online payment: off")}</span>
          </div>
          <p className="caption">
            {t(taking
              ? "Customers can reserve for pickup and pay at the counter, or take your own delivery and pay at the door. Courier delivery and online payment open once your HitPay account is approved."
              : "Set the opening hours below (they decide how long a pickup is held) and make sure at least one item is in stock.")}
          </p>
          <p><Link href="/shop" className="shop-link" target="_blank">{page.link.startsWith("/") ? t("Open the shop page") : page.link}</Link></p>
          {/* The counter QR (grilling-log Q59): a poster or 4 cards to print, all pointing at the fixed address /qr. */}
          <p><Link href="/shop/poster" className="shop-link" target="_blank">{t("Print the counter QR")}</Link></p>
        </section>

        <form action={saveShopDetails} className="card white stack">
          <h2 className="heading">{t("Seller details on every page")}</h2>
          <label className="shop-field">{t("Business name")}<input name="businessName" defaultValue={s.businessName} maxLength={120} /></label>
          <label className="shop-field">{t("SSM registration number")}<input name="registrationNumber" defaultValue={s.registrationNumber} maxLength={40} /></label>
          <label className="shop-field">{t("Address (also where customers pick up)")}<input name="address" defaultValue={s.address} maxLength={300} /></label>
          <label className="shop-field">{t("Shop phone")}<input name="phone" defaultValue={s.phone} maxLength={30} inputMode="tel" /></label>
          <label className="shop-field">{t("The most of one item in one order")}<input name="lineLimit" type="number" min={1} max={999} defaultValue={s.lineLimit} /></label>
          <label className="shop-field">{t("Staff call first when a door order is above (RM)")}<input name="doorCallAbove" type="number" min={0} step="0.01" defaultValue={s.doorCallAbove} /></label>
          <button type="submit" className="btn">{t("Save details")}</button>
        </form>

        <form action={saveShopHours} className="card white stack">
          <h2 className="heading">{t("Opening hours")}</h2>
          <p className="caption">{t("A pickup order is held until closing time. Leave both times empty for a closed day.")}</p>
          {week.map((d) => (
            <div key={d} className="shop-row" style={{ alignItems: "center" }}>
              <span className="strong" style={{ minWidth: 48 }}>{weekdayOf(d, locale)}</span>
              <span style={{ display: "flex", gap: 8 }}>
                <input className="field" type="time" name={`opens-${d}`} defaultValue={hours.get(d)?.opens ?? ""} aria-label={t("{day}: opens", { day: weekdayOf(d, locale) })} />
                <input className="field" type="time" name={`closes-${d}`} defaultValue={hours.get(d)?.closes ?? ""} aria-label={t("{day}: closes", { day: weekdayOf(d, locale) })} />
              </span>
            </div>
          ))}
          <button type="submit" className="btn">{t("Save opening hours")}</button>
        </form>

        <form action={saveShopDelivery} className="card white stack">
          <h2 className="heading">{t("Your own delivery, paid at the door")}</h2>
          <label className="shop-field">
            {t("Delivery areas, one per line: name, first postcode, last postcode, fee")}
            <textarea name="zones" rows={3} defaultValue={s.zones.map((z) => `${z.name}, ${z.from}, ${z.to}, ${z.fee.toFixed(2)}`).join("\n")} placeholder="PJ, 46000, 47999, 8.00" />
          </label>
          <p className="caption">{t("Delivery days")}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {week.map((d) => (
              <label key={d} className="chip-select line" style={{ gap: 6 }}><input type="checkbox" name={`slot-day-${d}`} defaultChecked={slotDays.has(d)} /> {weekdayOf(d, locale)}</label>
            ))}
          </div>
          <div className="shop-times">
            <label className="shop-field">{t("From")}<input type="time" name="starts" defaultValue={slot?.starts ?? ""} /></label>
            <label className="shop-field">{t("To")}<input type="time" name="ends" defaultValue={slot?.ends ?? ""} /></label>
            <label className="shop-field">{t("Order by")}<input type="time" name="orderBy" defaultValue={slot?.orderBy ?? ""} /></label>
          </div>
          <p className="caption">{t("No area or no delivery day: customers are offered pickup only.")}</p>
          <button type="submit" className="btn">{t("Save delivery")}</button>
        </form>

        <section className="card white stack">
          <h2 className="heading">{t("Items on the page")}</h2>
          <p className="caption">{t("Every item you manage is on the page with its POS price. Customers see a band, never your count.")}</p>
          <ul className="list">
            {page.products.map((p) => (
              <li key={p.id} className="row-item shop-row" style={{ alignItems: "center" }}>
                <span>{p.name}<span className="caption" style={{ display: "block" }}>{rm(p.price)} · {bandWords(p.band, p.backOn, locale)}</span></span>
                <form action={setShopListed}>
                  <input type="hidden" name="productId" value={p.id} />
                  <input type="hidden" name="listed" value="false" />
                  <button type="submit" className="chip-select line">{t("Take off")}</button>
                </form>
              </li>
            ))}
            {page.unlisted.map((p) => (
              <li key={p.id} className="row-item shop-row" style={{ alignItems: "center" }}>
                <span>{p.name}<span className="caption" style={{ display: "block" }}>{t("Not on the page")}</span></span>
                <form action={setShopListed}>
                  <input type="hidden" name="productId" value={p.id} />
                  <input type="hidden" name="listed" value="true" />
                  <button type="submit" className="chip-select line">{t("Put back")}</button>
                </form>
              </li>
            ))}
          </ul>
          {page.products.length + page.unlisted.length === 0 && <p className="caption">{t("No managed items yet. Link the items you reorder on the Setup page; they appear here by themselves.")}</p>}
        </section>

        <section className="card white stack">
          <div className="card-head">
            <h2 className="heading">{t("Latest online orders")}</h2>
            <Link href="/staff/online" className="chip-select line">{t("Work on orders")}</Link>
          </div>
          {page.orders.length === 0 && <p className="caption">{t("No online orders yet.")}</p>}
          <ul className="list">
            {page.orders.map((o) => (
              <li key={o.orderNumber} className="row-item shop-row">
                <span>{o.orderNumber} · {t(o.kind === "pickup" ? "Pickup" : "Shop delivery")}<span className="caption" style={{ display: "block" }}>{timeOf(o.placedAt, locale)} · {t(STATUS_WORDS[o.status as keyof typeof STATUS_WORDS] ?? "Cancelled")}</span></span>
                <span className="strong">{rm(o.total)}</span>
              </li>
            ))}
          </ul>
          {slot && <p className="caption">{t("Delivery slot")}: {clockOf(slot.starts, locale)}–{clockOf(slot.ends, locale)}</p>}
        </section>
      </div>
      <TabBar role="owner" active="/owner/shop" ready={OWNER_READY} />
    </main>
  );
}
