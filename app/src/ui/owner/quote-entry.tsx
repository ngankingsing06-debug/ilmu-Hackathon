"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "../icons";
import { useLanguage } from "../language";
import { explain, translate } from "../locale";
import { shrinkPhoto } from "../receive/sample-photo";
import { amount, rm } from "./format";
import { dayShort, parseAmount } from "./quote-format";
import type { QuoteEntry as Entry, QuoteField, ReadQuote, ReplyValues, Result } from "./types";

type Fields = Record<keyof ReplyValues, string>;
const EMPTY: Fields = { unitPrice: "", arrivesOn: "", validUntil: "", deliveryFee: "", freeDeliveryFrom: "", minimumQuantity: "" };
const MONEY: (keyof ReplyValues)[] = ["unitPrice", "deliveryFee", "freeDeliveryFrom"];
/** Money shows as 16.90, not 16.9 (r2, n3). */
const toFields = (v: ReplyValues): Fields =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === null ? "" : MONEY.includes(k as keyof ReplyValues) && typeof x === "number" ? x.toFixed(2) : String(x)])) as Fields;

const FIELD_NAMES: Record<keyof ReplyValues, string> = {
  unitPrice: "the unit price", deliveryFee: "the delivery fee", freeDeliveryFrom: "free delivery from", minimumQuantity: "the minimum order", arrivesOn: "the arrival", validUntil: "the price's end",
};

/**
 * Add a quote (review 2026-12-04 r1, B3): a Supplier's reply or price list for one item, pasted and read
 * with the same reader and checks as a negotiation reply, or typed. Saved as their reply or a price
 * list; the whole-order comparison then runs again.
 */
export function QuoteEntry({
  entry,
  initialSupplier,
  read,
  save,
}: {
  entry: Entry;
  initialSupplier: number | null;
  read: (ingredientId: number, supplierId: number, input: { text?: string; screenshot?: string }) => Promise<Result<ReadQuote>>;
  save: (ingredientId: number, supplierId: number, source: "reply" | "price_list", text: string | null, values: ReplyValues, confirmed?: boolean) => Promise<Result<unknown>>;
}) {
  const locale = useLanguage();
  const router = useRouter();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  // Who most likely sent it: the one asked, the demo's sample sender, the usual Supplier, then any real one.
  const first = initialSupplier ?? entry.suppliers.find((s) => s.name === entry.asked.at(-1))?.id ?? entry.sample?.supplierId
    ?? entry.suppliers.find((s) => s.name === entry.usual)?.id ?? entry.suppliers.find((s) => !s.sample)?.id ?? entry.suppliers[0]?.id ?? 0;
  const [supplierId, setSupplierId] = useState(first);
  // A price list unless they were asked or the demo has their reply (review r3 nit); pasting a reply switches.
  const [source, setSource] = useState<"reply" | "price_list">(entry.asked.length || entry.sample ? "reply" : "price_list");
  const [text, setText] = useState("");
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [result, setResult] = useState<ReadQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supplier = entry.suppliers.find((s) => s.id === supplierId);
  const last = supplier?.last ?? null;
  const ok = result?.ok ? result : null;
  const badge = entry.reader.using === "ilmu" ? `ILMU · ${entry.reader.model}` : t("Sample reader");

  async function readIt(input: { text?: string; screenshot?: string }) {
    setBusy(true);
    setError(null);
    const r = await read(entry.ingredientId, supplierId, input).catch(() => ({ ok: false as const, error: "Could not read that reply. Try again." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setResult(r.value);
    if (r.value.ok) {
      if (input.text !== undefined || input.screenshot !== undefined) setSource("reply");
      const { quantity: _, ...v } = r.value.reading;
      setFields(toFields(v));
      if (r.value.text) setText(r.value.text);
    }
  }

  async function saveIt(confirmed = false) {
    const values: ReplyValues = {
      unitPrice: parseAmount(fields.unitPrice), arrivesOn: fields.arrivesOn || null, validUntil: fields.validUntil || null,
      deliveryFee: parseAmount(fields.deliveryFee), freeDeliveryFrom: parseAmount(fields.freeDeliveryFrom), minimumQuantity: parseAmount(fields.minimumQuantity),
    };
    // Name the field that is wrong (r2, n3).
    const bad = (Object.entries(values) as [keyof ReplyValues, number | string | null][]).find(([, v]) => typeof v === "number" && Number.isNaN(v));
    if (bad) return setError(bad[0] === "minimumQuantity" ? "Enter the minimum order as a number" : `Enter ${FIELD_NAMES[bad[0]]} as an amount in RM`);
    setBusy(true);
    setError(null);
    const r = await save(entry.ingredientId, supplierId, source, text.trim() || null, values, confirmed).catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.push("/owner/quotes");
    router.refresh();
  }

  const evidence = (f: QuoteField) => ok?.evidence[f];
  const keptNote = (f: "deliveryFee" | "minimumQuantity") =>
    source === "reply" && last && fields[f] === "" && (f === "minimumQuantity" || fields.freeDeliveryFrom === "")
      ? t("not in the reply: kept from {where}", { where: t(last.source === "price_list" ? "{supplier}'s price list of {date}" : "{supplier}'s reply of {date}", { supplier: supplier!.name, date: dayShort(last.quotedOn, locale) }) })
      : null;
  const field = (f: keyof Fields, label: string, kind: "money" | "day" | "count", placeholder?: string) => {
    const from = evidence(f);
    const kept = f === "deliveryFee" || f === "minimumQuantity" ? keptNote(f) : null;
    return (
      <label key={f} className={kept ? "kept" : undefined}>
        {label}
        <input className="field" type={kind === "day" ? "date" : "text"} inputMode={kind === "day" ? undefined : "decimal"} value={fields[f]} placeholder={placeholder}
          onChange={(e) => setFields((x) => ({ ...x, [f]: e.target.value }))} />
        {from && <span className="evidence">{t("from")} <mark>{from}</mark></span>}
        {kept && <span className="evidence">{kept}</span>}
      </label>
    );
  };

  return (
    <div className="entry-grid">
      <section className="card" aria-label={t("Their quote")}>
        <div className="card-head">
          <h2 className="heading">{t("Their quote")}</h2>
          <div className="seg" role="tablist">
            <button type="button" role="tab" aria-selected={source === "reply"} onClick={() => setSource("reply")}>{t("Their reply")}</button>
            <button type="button" role="tab" aria-selected={source === "price_list"} onClick={() => setSource("price_list")}>{t("Price list")}</button>
          </div>
        </div>
        <label className="caption">{t("Supplier")}
          <select className="field" value={supplierId} onChange={(e) => { setSupplierId(Number(e.target.value)); setResult(null); }}>
            {entry.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.sample ? ` (${t("SAMPLE")})` : ""}</option>)}
          </select>
        </label>
        {last && (
          <p className="caption">
            {t("Last quote from {supplier}: {price} on {date}", { supplier: supplier!.name, price: rm(last.unitPrice), date: dayShort(last.quotedOn, locale) })}
          </p>
        )}
        <textarea className="msg-text" rows={4} value={text} onChange={(e) => { setText(e.target.value); setResult(null); }}
          placeholder={t(source === "reply" ? "Paste the WhatsApp message here" : "Paste the price list line here (optional)")} aria-label={t("Their quote")} />
        {entry.sample && !text && source === "reply" && (
          <button type="button" className="btn sm quiet link-btn" onClick={() => { setSupplierId(entry.sample!.supplierId); setText(entry.sample!.text); }}>
            {t("Use the demo's quote from {supplier}", { supplier: entry.sample.supplier })}
          </button>
        )}
        <div className="quotes-btns">
          <button type="button" className="btn quotes-outline" disabled={busy || !text.trim()} onClick={() => readIt({ text })}>{busy ? t("Reading…") : t("Read it")}</button>
          {/* Screenshots are read by ILMU only: without a key the demo says so instead of failing (r3 nit). */}
          <label className={`btn quiet shot-pick${entry.reader.using === "sample" ? " shot-off" : ""}`} title={entry.reader.using === "sample" ? t("Screenshots need ILMU, which is not set up in this demo: paste the text") : undefined}>
            <Icon name="image" /> {t(entry.reader.using === "sample" ? "Screenshot: needs ILMU" : "Share a screenshot")}
            <input type="file" accept="image/*" className="visually-hidden" disabled={busy || entry.reader.using === "sample"} onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const uri = await shrinkPhoto(file);
              if (!uri) return setError("That screenshot could not be sent. Try again, or paste the text.");
              await readIt({ screenshot: uri });
            }} />
          </label>
          <span className="tag line reader-badge">{badge}</span>
        </div>
        {result && !result.ok && <p className="quotes-why" role="status">{explain(locale, result.reason)} · {t("Enter the values yourself, or ask them again.")}</p>}
        <p className="caption">{t("Read it fills the values with the words each came from; ILMU never fills a gap. You can also type the values.")}</p>
      </section>

      <section className="card" aria-label={t("The quote")}>
        <div className="card-head">
          <h2 className="heading">{t("{item} · {quantity} for {date}", { item: entry.item, quantity: `${amount(entry.quantity, entry.unit)} ${entry.unit}`, date: dayShort(entry.neededBy, locale) })}</h2>
        </div>
        <div className="entry-fields">
          {field("unitPrice", t("Unit price (RM)"), "money")}
          {field("arrivesOn", t("Arrives"), "day")}
          {field("validUntil", t("Valid until"), "day")}
          {field("deliveryFee", t("Delivery fee (RM, 0 if free)"), "money", last && source === "reply" && last.deliveryFee !== null ? rm(last.deliveryFee) : undefined)}
          {field("freeDeliveryFrom", t("Free delivery from (RM)"), "money")}
          {field("minimumQuantity", t("Minimum order"), "count")}
        </div>
        <p className="caption">{t("Without an end date the price holds for today only. Only quotes arriving by the day you need them are used.")}</p>
        {error && <p className="field-error" role="alert">{explain(locale, error)}</p>}
        {error?.startsWith("Check the price:") && (
          <button type="button" className="btn sm quotes-outline" disabled={busy} onClick={() => saveIt(true)}>{t("Yes, this price is right: save it")}</button>
        )}
        <div className="quotes-btns">
          <button type="button" className="btn primary" disabled={busy || !supplierId} onClick={() => saveIt()}>{busy ? t("Saving…") : t("Save quote")}</button>
          <a href="/owner/quotes" className="btn quiet link-btn">{t("Back to quotes")}</a>
        </div>
      </section>
    </div>
  );
}
