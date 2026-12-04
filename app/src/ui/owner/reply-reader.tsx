"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Icon } from "../icons";
import { useLanguage } from "../language";
import { explain, translate } from "../locale";
import { shrinkPhoto } from "../receive/sample-photo";
import { amount, rm } from "./format";
import { dayShort, dayWeek } from "./quote-format";
import type { Negotiation, QuoteField, ReadReply, ReplyValues, Result } from "./types";

type Read = Extract<ReadReply, { ok: true }>;
const EMPTY: ReplyValues = { unitPrice: null, arrivesOn: null, validUntil: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null };

/** The reply with each value's words highlighted (the evidence the reader kept). */
function Highlighted({ text, evidence }: { text: string; evidence: string[] }) {
  const marks: [number, number][] = [];
  for (const e of evidence) {
    const at = text.indexOf(e);
    if (at >= 0 && !marks.some(([a, b]) => at < b && at + e.length > a)) marks.push([at, at + e.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  const parts: ReactNode[] = [];
  let from = 0;
  marks.forEach(([a, b], i) => {
    parts.push(text.slice(from, a), <mark key={i}>{text.slice(a, b)}</mark>);
    from = b;
  });
  parts.push(text.slice(from));
  return <>{parts}</>;
}

/**
 * Read a Supplier's reply (pic/stockvia-quotes-2): paste the text or share a screenshot; ILMU (or the
 * demo's sample reader) reads it, every value with the words it came from; values the reply does not
 * give are kept from the request or the Supplier's last quote and drawn dashed. The Owner checks,
 * may change a value, and saves: code then decides the next move.
 */
export function ReplyReader({
  negotiation: n,
  reader,
  sampleReplies,
  read,
  save,
}: {
  negotiation: Negotiation;
  reader: Negotiation["reader"];
  sampleReplies: string[];
  read: (id: number, input: { text?: string; screenshot?: string }) => Promise<Result<ReadReply>>;
  save: (id: number, text: string, values: ReplyValues, confirmed?: boolean, entered?: boolean) => Promise<Result<Negotiation>>;
}) {
  const locale = useLanguage();
  const router = useRouter();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [mode, setMode] = useState<"text" | "shot">("text");
  const [text, setText] = useState("");
  const [result, setResult] = useState<ReadReply | null>(null);
  const [values, setValues] = useState<ReplyValues | null>(null);
  const [editing, setEditing] = useState(false);
  // Values the Owner typed or changed: labelled "entered by you", never "read by the reader" (review r4).
  const [typed, setTyped] = useState<Set<keyof ReplyValues>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const badge = reader.using === "ilmu" ? `ILMU · ${reader.model}` : t("Sample reader");
  const ok: Read | null = result?.ok ? result : null;
  const shownText = ok?.text ?? (result && !result.ok && result.text ? result.text : text);

  async function readIt(input: { text?: string; screenshot?: string }) {
    setBusy(true);
    setError(null);
    const r = await read(n.id, input).catch(() => ({ ok: false as const, error: "Could not read that reply. Try again." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setResult(r.value);
    setTyped(new Set());
    if (r.value.ok) {
      const { quantity: _, ...v } = r.value.reading;
      setValues(v);
      setEditing(false);
    } else {
      setValues({ ...EMPTY });
      setEditing(true);
    }
  }

  async function saveIt(confirmed = false) {
    if (!values) return;
    setBusy(true);
    setError(null);
    const r = await save(n.id, shownText, values, confirmed, typed.size > 0 || !ok).catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.push(`/owner/quotes/${n.id}`);
    router.refresh();
  }

  const from = (field: QuoteField) => ok?.evidence[field];
  const set = (field: keyof ReplyValues, raw: string, kind: "money" | "day" | "count") => {
    const v = raw.trim() === "" ? null : kind === "day" ? raw : Number(raw);
    setValues((x) => ({ ...(x ?? EMPTY), [field]: v }));
    const wasRead = ok ? (ok.reading as ReplyValues)[field] : null;
    setTyped((s) => {
      const next = new Set(s);
      if (v === wasRead) next.delete(field);
      else next.add(field);
      return next;
    });
  };

  function field({ field, label, kind, value, source, kept }: { field: keyof ReplyValues; label: string; kind: "money" | "day" | "count"; value: string; source: string | null | undefined; kept: string | null }) {
    if (editing) {
      const current = values?.[field];
      return (
        <label key={field} className={`reply-field${source ? "" : " kept"}`}>
          <span className="caption">{label}</span>
          <input className="field" type={kind === "day" ? "date" : "text"} inputMode={kind === "day" ? undefined : "decimal"} defaultValue={current === null || current === undefined ? "" : String(current)}
            onBlur={(e) => set(field, e.target.value, kind)} aria-label={label} />
          {typed.has(field) ? <i className="caption">{t("entered by you")}</i> : kept && <i className="caption">{kept}</i>}
        </label>
      );
    }
    return (
      <div key={field} className={`reply-field${source ? "" : " kept"}`}>
        <span className="caption">{label}</span>
        <b>{value}</b>
        <i className="caption">{typed.has(field) ? t("entered by you") : source ? <>{t("from")} <mark>{source}</mark></> : kept}</i>
      </div>
    );
  }

  const v = values ?? EMPTY;
  const k = ok?.kept ?? null;
  const keptFrom = k ? t(k.source === "price_list" ? "{supplier}'s price list of {date}" : k.source === "reply" ? "{supplier}'s reply of {date}" : "{supplier}'s sample quote of {date}", { supplier: n.supplier, date: dayShort(k.quotedOn, locale) }) : "";
  const fee = v.deliveryFee ?? (k && v.freeDeliveryFrom === null ? k.deliveryFee : null);
  const free = v.freeDeliveryFrom ?? (k && v.deliveryFee === null ? k.freeDeliveryFrom : null);
  const delivery = fee === null && free === null ? t("not known") : [fee === null ? null : fee === 0 ? t("free") : rm(fee), free === null ? null : t("free on {from}+", { from: rm(free) })].filter(Boolean).join(" · ");
  const minimum = v.minimumQuantity ?? k?.minimumQuantity ?? 0;

  return (
    <>
    {n.status !== "countered" && (
      <section className="card amber" role="alert">
        <p className="body-text">{t(n.status === "closed"
          ? "This negotiation was closed in another tab or window: their reply was not saved. Open the negotiation to see where it stands."
          : "This negotiation was decided in another tab or window: their reply was not saved. Open the negotiation to see where it stands.")}</p>
        <a href={`/owner/quotes/${n.id}`} className="text-link">{t("Open the negotiation")}</a>
      </section>
    )}
    <div className="reply-grid">
      <section className="card" aria-label={t("Their reply")}>
        <div className="card-head">
          <h2 className="heading">{t("Their reply")}</h2>
          <div className="seg" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "text"} onClick={() => setMode("text")}>{t("Paste text")}</button>
            {/* Screenshots are read by ILMU only: without a key the demo says so (r3 nit). */}
            <button type="button" role="tab" aria-selected={mode === "shot"} disabled={reader.using === "sample"} title={reader.using === "sample" ? t("Screenshots need ILMU, which is not set up in this demo: paste the text") : undefined} onClick={() => setMode("shot")}>{t(reader.using === "sample" ? "Screenshot: needs ILMU" : "Share a screenshot")}</button>
          </div>
        </div>
        {result ? (
          <div className="wa-bubble">
            <p className="thread-who">{t("{supplier} · WhatsApp", { supplier: n.supplier })}</p>
            <p><Highlighted text={shownText} evidence={Object.values(ok?.evidence ?? {}).filter((e): e is string => typeof e === "string")} /></p>
          </div>
        ) : mode === "text" ? (
          <>
            <textarea className="msg-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Paste the WhatsApp message here")} aria-label={t("Their reply")} />
            {sampleReplies.length > 0 && !text && (
              <button type="button" className="btn sm quiet link-btn" onClick={() => setText(sampleReplies[0]!)}>{t("Use the demo's reply from {supplier}", { supplier: n.supplier })}</button>
            )}
            {sampleReplies.length > 1 && (
              // The Examples' other replies (review r4, B4): each is handed to you for a different reason.
              <div className="try-replies">
                <span className="caption">{t("Try another reply (each is handed to you for a different reason):")}</span>
                {sampleReplies.slice(1).map((r) => (
                  <button key={r} type="button" className={`btn sm${text === r ? " primary" : ""}`} aria-pressed={text === r} onClick={() => setText(r)}>“{r}”</button>
                ))}
              </div>
            )}
            <button type="button" className="btn primary" disabled={busy || !text.trim()} onClick={() => readIt({ text })}>
              {busy ? t("Reading…") : t("Read it")}
            </button>
          </>
        ) : (
          <label className="btn shot-pick">
            <Icon name="image" /> {busy ? t("Reading…") : t("Choose the screenshot")}
            <input type="file" accept="image/*" className="visually-hidden" disabled={busy} onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const uri = await shrinkPhoto(file);
              if (!uri) return setError("That screenshot could not be sent. Try again, or paste the text.");
              await readIt({ screenshot: uri });
            }} />
          </label>
        )}
        <p className="caption">{t("Highlighted: the words each value was read from. A screenshot is read in two steps: ILMU copies the message text, then reads it the same way.")}</p>
        {result && (
          <button type="button" className="btn sm quiet link-btn" disabled={busy} onClick={() => { setResult(null); setValues(null); setEditing(false); }}>{t("Read another reply")}</button>
        )}
        {ok && ok.preview.total !== null && (
          <p className="quotes-why">
            <b>{t("When you save:")}</b>{" "}
            {t("the comparison runs again. {item} from {supplier} becomes {quantity} × {price} = {total} (was {was})", {
              item: n.item, supplier: n.supplier, quantity: amount(ok.preview.quantity, n.unit), price: rm(ok.preview.unitPrice!), total: rm(ok.preview.total), was: rm(ok.preview.was),
            })}
            {ok.preview.staysFree === true && ok.preview.freeDeliveryFrom !== null
              ? t("; {supplier}'s order stays over {from}, so delivery stays free.", { supplier: n.supplier, from: rm(ok.preview.freeDeliveryFrom) })
              : ok.preview.staysFree === false ? t("; {supplier}'s order falls under {from}: a delivery fee applies.", { supplier: n.supplier, from: rm(ok.preview.freeDeliveryFrom!) }) : "."}
          </p>
        )}
      </section>

      <section className="card" aria-label={t("What the reader read")}>
        <div className="card-head">
          <h2 className="heading">{result && !result.ok ? t("Entered by you") : reader.using === "ilmu" ? t("What ILMU read") : t("What the sample reader read")}</h2>
          <span className="tag line reader-badge">{badge}</span>
        </div>
        {!result && <p className="body-text muted">{t("Paste their reply and press Read it. Nothing is saved until you press Save quote.")}</p>}
        {result && !result.ok && (
          <p className="quotes-why" role="status">{explain(locale, result.reason)} · {t("Enter the values yourself, or ask them again.")}</p>
        )}
        {result && values && (
          <>
            <div className="reply-fields">
              {field({ field: "unitPrice", label: t("Unit price"), kind: "money", value: v.unitPrice === null ? t("not in the reply") : rm(v.unitPrice), source: from("unitPrice"), kept: v.unitPrice === null ? t("not in the reply: ask them") : null })}
              {field({ field: "arrivesOn", label: t("Arrives"), kind: "day", value: v.arrivesOn === null ? t("not in the reply") : dayWeek(v.arrivesOn, locale), source: from("arrivesOn"), kept: v.arrivesOn === null ? t("not in the reply: ask them") : null })}
              {field({ field: "validUntil", label: t("Valid until"), kind: "day", value: v.validUntil === null ? t("today only") : dayWeek(v.validUntil, locale), source: from("validUntil"), kept: t("not in the reply: the price holds for today only") })}
              <div className="reply-field kept">
                <span className="caption">{t("Quantity")}</span>
                <b>{amount(ok?.reading.quantity ?? n.quantity, n.unit)} {n.unit}</b>
                <i className="caption">{ok?.evidence.quantity ? <>{t("from")} <mark>{ok.evidence.quantity}</mark></> : t("not in the reply: the {quantity} you asked for", { quantity: `${amount(n.quantity, n.unit)} ${n.unit}` })}</i>
              </div>
              {field({ field: "deliveryFee", label: t("Delivery"), kind: "money", value: delivery, source: from("deliveryFee") ?? from("freeDeliveryFrom"), kept: k ? t("not in the reply: kept from {where}", { where: keptFrom }) : t("not in the reply") })}
              {field({ field: "minimumQuantity", label: t("Minimum order"), kind: "count", value: minimum === 0 ? t("none") : `${amount(minimum, n.unit)} ${n.unit}`, source: from("minimumQuantity"), kept: k ? t("not in the reply: kept from {date}", { date: dayShort(k.quotedOn, locale) }) : t("not in the reply") })}
            </div>
            <p className="caption">
              {t("A value is kept only if its words are in the message and hold that number; ILMU never fills a gap. Dashed boxes are not in this reply: your request (quantity) or {supplier}'s last quote (delivery, minimum). Without an ILMU key, the demo's sample reader answers and this badge says “Sample reader”.", { supplier: n.supplier })}
            </p>
            {error && <p className="caption red-ink" role="alert">{explain(locale, error)}</p>}
            {error?.startsWith("Check the price:") && (
              <button type="button" className="btn sm quotes-outline" disabled={busy} onClick={() => saveIt(true)}>{t("Yes, this price is right: save it")}</button>
            )}
            <div className="quotes-btns">
              <button type="button" className="btn primary" disabled={busy || !shownText.trim() || n.status !== "countered"} onClick={() => saveIt()}>{busy ? t("Saving…") : t(v.unitPrice === null ? "Save their reply (no price: not a quote)" : "Save quote")}</button>
              {!editing && <button type="button" className="btn quiet link-btn" onClick={() => setEditing(true)}>{t("Change a value")}</button>}
            </div>
          </>
        )}
        {!(result && values) && error && <p className="caption red-ink" role="alert">{explain(locale, error)}</p>}
      </section>
    </div>
    </>
  );
}
