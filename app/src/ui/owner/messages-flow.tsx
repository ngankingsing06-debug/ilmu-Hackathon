"use client";

import { Text, useLanguage } from "../language";
import { explain, localeTags, translate } from "../locale";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../icons";
import { amount, rm } from "./format";
import { dayShort, dayWeek } from "./quote-format";
import type { Message, Messages, PurchaseSummary, Result } from "./types";
import { useSaves } from "./use-saves";

const KIND: Record<Message["kind"], { title: string; icon: IconName }> = {
  order: { title: "Order", icon: "cart" },
  price: { title: "Price", icon: "chart" },
  return: { title: "Return", icon: "ret" },
};

function what(m: Message) {
  if (m.kind === "order") return `order${m.amount === null ? "" : ` · ${rm(m.amount)}`}`;
  if (m.id.startsWith("confirm:")) return "price confirmation";
  if (m.kind === "price") return `price request${m.amount === null ? "" : ` · asks ${rm(m.amount)} less per unit`}`;
  return `return${m.amount === null ? "" : ` · credit ${rm(m.amount)}`}`;
}

/** How long the Owner stops typing before an edited message is saved. */
const TYPING_PAUSE_MS = 1000;
const messageGroups = [
  { kind: "order", heading: "Purchase orders" },
  { kind: "price", heading: "Price negotiations" },
  { kind: "return", heading: "Supplier returns" },
] as const;

function DraftSummary({ message }: { message: Message }) {
  const locale = useLanguage();
  const t = (key: string) => translate(locale, key);
  const date = new Intl.DateTimeFormat(localeTags[locale], { dateStyle: "medium", timeZone: "UTC" });
  const summary = message.summary;
  if (!summary) return null;
  if (summary.kind === "order") return <>
    <p className="caption">{t("Delivery date")} · {date.format(new Date(summary.deliverOn))}{summary.contract && <> · {t("Contract supplier · no price talk")}</>}</p>
    <ul className="draft-lines">{summary.lines.map(line => <li key={line.ingredient}><span>{line.ingredient}</span><strong>{amount(line.quantity, line.unit)}</strong></li>)}</ul>
  </>;
  if (summary.kind === "return") return <p className="caption">{summary.ingredient} · {amount(summary.quantity, summary.unit)} ·
    {" "}{translate(locale, "window ends {date}", { date: date.format(new Date(summary.windowEnds)) })}</p>;
  const saving = message.amount;
  return <>
    <p className="draft-product">{summary.ingredient}</p>
    <dl className="negotiation-facts">
      <div><dt>{t("Current unit price")}</dt><dd>{rm(summary.currentPrice)}</dd></div>
      <div><dt>{t("Alternative quote")}</dt><dd>{rm(summary.quotedPrice)}</dd></div>
      {saving !== null && <div className="draft-savings"><dt>{t("Potential savings per unit")}</dt><dd>{rm(saving)}
        {summary.currentPrice > 0 && <small> · {new Intl.NumberFormat(localeTags[locale], { style: "percent", maximumFractionDigits: 1 }).format(saving / summary.currentPrice)}</small>}</dd></div>}
    </dl>
  </>;
}

/** A bottom sheet (DESIGN.md §4): tapping the backdrop or pressing Escape is "Not now"; no default button. */
function Sheet({ label, onDismiss, children }: { label: string; onDismiss: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement;
    element.showModal();
    element.querySelector<HTMLElement>(".sheet")?.focus();
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={dialog} className="sheet-layer" aria-label={label} onCancel={(event) => {
      event.preventDefault();
      onDismiss();
    }}>
      <div className="sheet-backdrop" data-testid="sheet-backdrop" onClick={onDismiss} aria-hidden="true" />
      <div className="sheet" tabIndex={-1}>
        <span className="sheet-handle" aria-hidden="true" />
        {children}
      </div>
    </dialog>
  );
}

type Step = { at: "confirm" } | { at: "message"; index: number } | { at: "ask"; index: number } | null;

/** Grow a message box to its whole text (wrapped lines too), so nothing hides in a scroll area (review r4 nit). */
function fitText(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight + 2}px`;
}

/**
 * Messages to send (pic/05 screen 3) and the send flow (pic/06 screens 1–2). The agent drafts; the
 * Owner edits, switches off, confirms in a sheet, then each message is opened in WhatsApp and the
 * Owner says whether it went out. In the demo store the numbers are made up, so "Mark as sent"
 * stands in for WhatsApp and goes straight to the next one (spec story 42).
 */
export function MessagesFlow({
  initial,
  maxLength,
  edit,
  toggle,
  markSent,
  skip,
  summary = null,
  deliverOn,
  applyComparison,
}: {
  /** Messages reached before "Next" (review r3, I8): apply tonight's quotes from here. */
  applyComparison?: () => Promise<Result<void>>;
  initial: Messages;
  /** The Quotes step's totals once its comparison is tonight's orders (pic/stockvia-quotes-4). */
  summary?: PurchaseSummary | null;
  deliverOn?: string;
  /** The server's limit on a message (screens MAX_MESSAGE_LENGTH). */
  maxLength: number;
  edit: (id: string, text: string) => Promise<Result<Messages>>;
  toggle: (id: string, on: boolean) => Promise<Result<Messages>>;
  markSent: (id: string) => Promise<Result<void>>;
  skip: (id: string) => Promise<Result<void>>;
}) {
  const router = useRouter();
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, number | string>) => translate(locale, key, values);
  const { value, setValue, error, saving, save } = useSaves(initial);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [step, setStep] = useState<Step>(null);
  const [queue, setQueue] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [flowError, setFlowError] = useState<string | null>(null);
  const [done, setDone] = useState({ sent: 0, skipped: 0 });
  const toSend = value.messages.filter((m) => m.on);

  // Back from WhatsApp (real shops): ask whether it went out. Client-side only until the backend
  // stores opened_at (ticket 09, backend gaps), so a PWA restarted by the phone forgets the question.
  useEffect(() => {
    if (step?.at !== "message" || value.demo) return;
    const onVisible = () => document.visibilityState === "visible" && setStep({ at: "ask", index: step.index });
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [step, value.demo]);

  function setOn(m: Message, on: boolean) {
    setValue((v) => ({ ...v, messages: v.messages.map((x) => (x.id === m.id ? { ...x, on } : x)) }));
    save(() => toggle(m.id, on));
  }

  function saveText(m: Message, { typing = false } = {}) {
    const text = drafts[m.id];
    if (text === undefined || text === m.text) return;
    if (!text.trim()) {
      // Still typing into an emptied box: leave it; leaving the box puts the saved text back.
      if (typing) return;
      // An empty message cannot be sent: put the saved text back rather than show a blank box (r3 nit 7).
      setDrafts(({ [m.id]: _, ...rest }) => rest);
      return;
    }
    setValue((v) => ({ ...v, messages: v.messages.map((x) => (x.id === m.id ? { ...x, text } : x)) }));
    save(() => edit(m.id, text));
  }

  async function answer(kind: "sent" | "skip") {
    if (step?.at !== "message" && step?.at !== "ask") return;
    const m = queue[step.index]!;
    setBusy(true);
    const result = await (kind === "sent" ? markSent(m.id) : skip(m.id));
    setBusy(false);
    if (!result.ok) return setFlowError(result.error);
    setFlowError(null);
    const tally = { sent: done.sent + (kind === "sent" ? 1 : 0), skipped: done.skipped + (kind === "skip" ? 1 : 0) };
    setDone(tally);
    if (step.index + 1 < queue.length) setStep({ at: "message", index: step.index + 1 });
    else router.push("/owner/orders");
  }

  // Saved once the Owner stops typing for a second (r5 nit 6), not only when the box loses focus.
  // saveText reads the same drafts and messages this effect depends on.
  useEffect(() => {
    const dirty = value.messages.filter((m) => drafts[m.id] !== undefined && drafts[m.id] !== m.text && drafts[m.id]!.trim());
    if (!dirty.length) return;
    const timer = setTimeout(() => dirty.forEach((m) => saveText(m, { typing: true })), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [drafts, value.messages]);

  const current = step && step.at !== "confirm" ? queue[step.index] : undefined;
  const pendingEdits = Object.entries(drafts).some(([id, text]) => value.messages.find((m) => m.id === id)?.text !== text);

  /** An order's note in the reader's language (the Quotes step's facts); other kinds keep the agent's note. */
  function noteOf(m: Message) {
    const o = m.order;
    // A price agreed after its order went out (review r6, F1).
    const sentOrder = m.id.startsWith("confirm:") ? m.note.match(/PO-\d+/)?.[0] : undefined;
    if (sentOrder) return t("Price agreed after {order} went out: asks them to invoice it at that price", { order: sentOrder });
    if (!o) return m.note;
    const total = o.total === null ? t("price unknown") : rm(o.total);
    // An add-on after sending, or a later delivery agreed apart, says so first (review r5, R5-1, R5-2).
    const lead = o.addOn ? `${t("Add-on to tonight's sent order")} · ` : deliverOn && o.deliverOn > deliverOn ? `${t("Later delivery, as agreed")} · ` : "";
    if (o.contract) return `${lead}${t("Contract supplier · no price talk")} · ${total}`;
    const items = t(o.items === 1 ? "{count} item" : "{count} items", { count: o.items });
    if (o.onRecord.length) return `${lead}${items} · ${total} · ${t("{items} had no quote: price on record", { items: o.onRecord.join(", ") })}`;
    const head = deliverOn ? `${items} ${t("for {date}", { date: dayWeek(o.deliverOn, locale) })}` : items;
    return `${lead}${head} · ${total}${o.freeDeliveryFrom !== null ? ` · ${t("free delivery ({from}+)", { from: rm(o.freeDeliveryFrom) })}` : ""}`;
  }
  // A later delivery agreed apart costs its own fee: taken off what was saved (review r5, R5-1).
  const savedToday = summary ? Math.round((summary.savedByCombining + summary.counterSaved + summary.orderDeals.reduce((n, d) => n + d.saved, 0)) * 100) / 100 : 0;
  const ups = summary?.priceChanges.filter((p) => p.change > 0).sort((a, b) => b.change - a.change) ?? [];

  return (
    <>
      {value.quotesNotApplied && applyComparison && (
        <div className="card amber quotes-line" role="alert">
          <span className="body-text"><b>{t("Your quotes are not applied yet.")}</b> {t("These messages are the Buy step's list at the prices on record. Use the comparison so tonight's orders carry the quotes, agreed prices and deals.")}</span>
          <button type="button" className="btn sm primary" disabled={saving} onClick={async () => {
            const r = await applyComparison();
            if (r.ok) router.refresh();
          }}>{t("Use the comparison")}</button>
        </div>
      )}
      {summary && summary.notOrdered.length > 0 && (
        <div className="card amber quotes-line" role="status">
          <span className="body-text">
            <b>{t("Not ordered tonight:")}</b>{" "}
            {summary.notOrdered.map((n) => `${n.item} × ${n.quantity}${n.unit === "pcs" ? "" : ` ${n.unit}`} (${explain(locale, n.reason)})`).join("; ")}
          </span>
          <a href="/owner/quotes" className="text-link">{t("Order anyway on Quotes")}</a>
        </div>
      )}
      {value.demo && value.messages.length > 0 && (
        <p className="demo-note"><b>{t("Demo store:")}</b> {t("the WhatsApp numbers are made up, so nothing opens. You see each message in full and mark it as sent. In a real shop each one opens your WhatsApp with the message ready.")}</p>
      )}
      {summary && summary.orders > 0 && (
        <div className="quotes-summary" role="region" aria-label={t("Tonight's orders")}>
          <div>
            <span className="caption">{t(summary.orders === 1 ? "{count} order" : "{count} orders", { count: summary.orders })}</span>
            <b className="quotes-big num">{summary.total === null ? t("price unknown") : rm(summary.total)}</b>
            <span className="caption">
              {summary.maxOrderTotal !== null && summary.largest !== null
                ? t(summary.largest <= summary.maxOrderTotal ? "each under your {max} limit (largest {largest})" : "the largest ({largest}) is over your {max} limit: you decide", { max: rm(summary.maxOrderTotal), largest: rm(summary.largest) })
                : ""}
            </span>
          </div>
          {/* Nothing saved: no "Saved RM 0.00" card (review r5 nit). */}
          {savedToday > 0 && <div>
            <span className="caption">{t("Saved today · vs each item at its cheapest quote")}</span>
            <b className="quotes-key num">{rm(savedToday)}</b>
            <span className="caption">
              {t("combining {combining}", { combining: rm(summary.savedByCombining) })}
              {summary.laterCost > 0 && `; ${t("the later delivery costs {amount} more than ordering on time: not a saving", { amount: rm(summary.laterCost) })}`}
              {summary.counterSaved > 0 && ` + ${t("counter-offer {amount}", { amount: rm(summary.counterSaved) })} (${summary.counters.filter((c) => c.perUnit > 0).map((c) => `${c.quantity} × ${rm(c.perUnit)}`).join(", ")})`}
              {summary.orderDeals.map((d) => ` + ${t("combined-order discount {amount} ({supplier})", { supplier: d.supplier, amount: rm(d.saved) })}`).join("")}

              {summary.counters.filter((c) => c.perUnit < 0).map((c) => `; ${t("{item}: agreed {amount} more than their first offer", { item: c.item, amount: rm(Math.round(-c.perUnit * c.quantity * 100) / 100) })}`).join("")}
            </span>
          </div>}
          <div>
            <span className="caption">{summary.pricedOn ? t("Price changes since {date} · not savings", { date: dayShort(summary.pricedOn, locale) }) : t("Price changes · not savings")}</span>
            <b className="quotes-key">{ups.length ? t("{item} up: {amount} more", { item: ups[0]!.item, amount: rm(ups[0]!.change) }) : t("No price went up")}</b>
            <span className="caption">{ups[0]?.before != null ? t("after the agreed price (was {amount})", { amount: rm(ups[0].before) }) : ""}</span>
          </div>
        </div>
      )}
      {value.messages.length === 0 && (
        <section className="card">
          <p className="body-text"><Text>{"Nothing waiting to be sent tonight."}</Text></p>
        </section>
      )}
      {messageGroups.map(({ kind, heading }) => {
        const messages = value.messages.filter(message => message.kind === kind);
        if (messages.length === 0) return null;
        return <section className="supplier-group" key={kind} data-kind={kind} aria-labelledby={`message-group-${kind}`}>
          <header><h2 id={`message-group-${kind}`} className="heading">{t(heading)}</h2><span className="count-label">{messages.length}</span></header>
          <div className="supplier-grid">
            {messages.map((m) => (
        <section key={m.id} className={`card msg supplier-card${m.on ? "" : " off"}`} data-kind={m.kind} aria-label={`${t(KIND[m.kind].title)} · ${m.supplier}`}>
          <div className="supplier-card-head">
            <div className="supplier-identity">
              <span className="supplier-icon"><Icon name={KIND[m.kind].icon} size={19} /></span>
              <div>
                  <h3 className="heading">{m.supplier}</h3>
              </div>
            </div>
            <label className="supplier-toggle">
              <span>{t("Include")}</span>
              <input type="checkbox" role="switch" className="switch" checked={m.on} onChange={(e) => setOn(m, e.target.checked)} aria-label={t("Include {type} for {supplier}", { type: t(KIND[m.kind].title), supplier: m.supplier })} />
            </label>
          </div>
          {m.skipped && <span className="chip supplier-status"><Text>{"Not sent"}</Text></span>}
          <DraftSummary message={m} />
          {/* An order's note says what the summary cannot: an add-on, a later delivery, prices on record. */}
          {(m.kind === "order" || !m.summary) && <p className="caption">{noteOf(m)}</p>}
          {/* The box was measured while closed (0 high): measure it again when it opens. */}
          <details className="supplier-editor" name="supplier-drafts" onToggle={(e) => fitText(e.currentTarget.querySelector("textarea"))}>
            <summary>{t("Review or edit message")}</summary>
          <textarea
            className="msg-text"
            aria-label={t("{type} draft for {supplier}", { type: t(KIND[m.kind].title), supplier: m.supplier })}
            value={drafts[m.id] ?? m.text}
            disabled={!m.on}
            rows={(drafts[m.id] ?? m.text).split("\n").length + 1}
            ref={fitText}
            onChange={(e) => setDrafts((d) => ({ ...d, [m.id]: e.target.value }))}
            maxLength={maxLength}
            onBlur={() => saveText(m)}
          />
            {m.kind !== "order" && m.summary && m.note && <p className="caption">{noteOf(m)}</p>}
          </details>
        </section>
      ))}

          </div>
        </section>;
      })}
      <div className="footer messages-footer supplier-footer">
        <span>{t("{count} selected", { count: toSend.length })}</span>
        {summary && <p className="caption">{t("Nothing is paid here: payment is recorded on each order in Orders. The goods are checked at receiving.")}</p>}
        {error && (
          <p className="caption red-ink" role="alert" style={{ textAlign: "center" }}>
            {error}
          </p>
        )}
        <button
          type="button"
          className="btn primary"
          disabled={toSend.length === 0 || saving || pendingEdits}
          onClick={() => {
            setQueue(toSend);
            setDone({ sent: 0, skipped: 0 });
            setStep({ at: "confirm" });
          }}
        >
          <Icon name="right" />
          {saving || pendingEdits ? t("Saving…") : t(toSend.length === 1 ? "Send {count} message" : "Send {count} messages", { count: toSend.length })}
        </button>
      </div>

      {step?.at === "confirm" && (
        <Sheet label={t(queue.length === 1 ? "Send {count} message?" : "Send {count} messages?", { count: queue.length })} onDismiss={() => setStep(null)}>
          <h2 className="title">
            {t(queue.length === 1 ? "Send {count} message?" : "Send {count} messages?", { count: queue.length })}
          </h2>
          <p className="body-text muted">
            <Text>{value.demo ? "Demo messages stay in Stockvia." : "Review and send each draft in WhatsApp."}</Text>
          </p>
          <ol className="list sheet-list">
            {queue.map((m, i) => (
              <li key={m.id} className="row-item">
                <div className="row-main">
                  <span className="thumb sm" aria-hidden="true">
                    <Icon name={KIND[m.kind].icon} size={18} />
                  </span>
                  <span className="row-name">
                    {m.supplier}
                    <span className="caption" style={{ display: "block" }}>
                      {what(m)}
                    </span>
                  </span>
                  <span className="num caption">{i + 1}</span>
                </div>
              </li>
            ))}
          </ol>
          <p className="note">
            <Icon name="lock" size={14} /> <Text>{"Payment is recorded separately."}</Text>
          </p>
          <button type="button" className="btn" onClick={() => setStep({ at: "message", index: 0 })}>
            {t(value.demo ? "Show message {index} of {total}" : "Open WhatsApp · {index} of {total}", { index: 1, total: queue.length })}
          </button>
          <button type="button" className="btn quiet" onClick={() => setStep(null)}>
            <Text>{"Not now"}</Text>
          </button>
        </Sheet>
      )}

      {current && step && step.at !== "confirm" && (
        <Sheet label={t("Message {index} of {total}", { index: step.index + 1, total: queue.length })} onDismiss={() => setStep(null)}>
          <p className="caption">
            {t("Message {index} of {total}", { index: step.index + 1, total: queue.length })} · {current.supplier}
          </p>
          <h2 className="title"><Text>{step.at === "ask" ? "Did that message go out?" : value.demo ? "Mark it as sent?" : "Open it in WhatsApp"}</Text></h2>
          <p className="msg-full">{current.text}</p>
          {flowError && (
            <p className="caption red-ink" role="alert">
              {explain(locale, flowError)}
            </p>
          )}
          {step.at === "message" && value.demo && (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => answer("sent")}>
                <Icon name="check" stroke={2.4} /> <Text>{"Mark as sent"}</Text>
              </button>
              <button type="button" className="btn quiet" disabled={busy} onClick={() => answer("skip")}>
                <Text>{"Skip this one"}</Text>
              </button>
              <details className="caption">
                <summary><Text>{"The WhatsApp link (not opened in the demo)"}</Text></summary>
                <code className="link-text">{current.link}</code>
              </details>
            </>
          )}
          {step.at === "message" && !value.demo && (
            <a className="btn" href={current.link} target="_blank" rel="noopener noreferrer">
              {t("Open WhatsApp · {index} of {total}", { index: step.index + 1, total: queue.length })}
            </a>
          )}
          {step.at === "ask" && (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => answer("sent")}>
                <Icon name="check" stroke={2.4} /> <Text>Sent · open the next one</Text>
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => setStep({ at: "message", index: step.index })}>
                <Text>Not sent — try again</Text>
              </button>
              <div className="pair">
                <button type="button" className="btn quiet" disabled={busy} onClick={() => answer("skip")}>
                  <Text>{"Skip this one"}</Text>
                </button>
                <button type="button" className="btn quiet" disabled={busy} onClick={() => setFlowError("Fixing a number needs Settings, which is not built yet. Skip this one for now.")}><Text>{"Wrong number"}</Text>
                </button>
              </div>
            </>
          )}
          <p className="caption" style={{ textAlign: "center" }}>
            <Text>Skipped messages stay here as “Not sent”.</Text> {done.sent > 0 && t("{count} sent so far.", { count: done.sent })}
          </p>
        </Sheet>
      )}
    </>
  );
}
