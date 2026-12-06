import Link from "next/link";
import type { ReactNode } from "react";
import { translate, type Locale } from "../locale";
import { dayWeek, timeOf } from "./quote-format";
import { noteWords, type RoundNoteView } from "./ready-to-order";

/** One Supplier as the Suppliers list shows them (data from `screens`, OwnerSupplier). */
export interface SupplierView {
  id: number;
  name: string;
  items: string[];
  leadDays: number;
  telegram: "connected" | "link-made" | "not-tapped" | "off";
  tappedBy: string | null;
  linkMadeAt: string | null;
  lastMessageAt: string | null;
}

export interface ChatMessageView {
  id: number;
  direction: "in" | "out";
  channel: "telegram" | "whatsapp";
  status: "sent" | "prepared" | "failed" | "received" | "paused";
  text: string | null;
  at: string;
  by: "agent" | "owner" | "supplier";
  link: string | null;
  failure: string | null;
  files: { id: number; kind: "photo" | "document"; fileName: string | null; size: number | null; kept: boolean; note: string | null }[];
}

/** "2026-12-05T01:00:00Z" → "2026-12-05" in Malaysia. */
const dayOf = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
const when = (at: string, locale: Locale) => `${dayWeek(dayOf(at), locale)} · ${timeOf(at, locale)}`;

/**
 * One Supplier card (pic/stockvia-shop-5-negotiation.png, 23): how Stockvia reaches them, what they
 * supply, and (until they tap it) the button that sends their one-time Telegram link.
 */
export function SupplierCard({ s, locale, linkForm, cancel }: { s: SupplierView; locale: Locale; linkForm: ReactNode; cancel: ReactNode }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const waiting = s.telegram === "not-tapped" || s.telegram === "link-made";
  const pill =
    s.telegram === "connected" ? <span className="chip solid">{t("Telegram ✓")}</span>
    : waiting ? <span className="chip line-chip">{t("Link not tapped")}</span>
    : <span className="chip line-chip">{t("WhatsApp")}</span>;
  const about = [s.items.length ? s.items.slice(0, 4).join(", ") + (s.items.length > 4 ? "…" : "") : null, t("order {days} days ahead", { days: s.leadDays })].filter(Boolean).join(" · ");
  return (
    <li className={`card white supplier-card${waiting ? " focus" : ""}`}>
      <div className="connection-head">
        <b>{s.name}</b>
        {pill}
      </div>
      <p className="caption">{about}</p>
      {s.telegram === "connected" && s.tappedBy && <p className="caption">{t("Tapped by {name} on Telegram", { name: s.tappedBy })}</p>}
      {waiting && <p className="caption">{t("Until they tap it, Stockvia prepares messages for you to send on WhatsApp.")}</p>}
      {s.telegram === "link-made" && s.linkMadeAt && (
        <p className="caption">{t("Link made {when}, not tapped yet.", { when: when(s.linkMadeAt, locale) })}</p>
      )}
      {waiting && linkForm}
      <div className="supplier-card-foot">
        <Link className="chip-select line" href={`/owner/suppliers/${s.id}`}>
          {s.lastMessageAt ? t("Messages · last {when}", { when: when(s.lastMessageAt, locale) }) : t("Messages")}
        </Link>
        {s.telegram === "link-made" && cancel}
      </div>
    </li>
  );
}

/**
 * A Supplier's conversation (pic/stockvia-shop-5-negotiation.png, 24): every message in and out, kept, with
 * the agent's notes (what it read and decided) between them, in time order.
 */
export function SupplierThread({ messages, supplier, locale, notes = [], reader = "stand-in" }: {
  messages: ChatMessageView[]; supplier: string; locale: Locale; notes?: RoundNoteView[]; reader?: "ilmu" | "code" | "stand-in";
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!messages.length && !notes.length) return <p className="caption">{t("No messages with {supplier} yet.", { supplier })}</p>;
  let lastDay = "";
  // Each note right after the message that was newest when the agent wrote it (times can tie to the second).
  const placed = new Set(messages.map((m) => m.id));
  const items: { m: ChatMessageView | null; n: RoundNoteView | null }[] = notes.filter((n) => !placed.has(n.afterMessageId)).map((n) => ({ m: null, n }));
  for (const m of messages) {
    items.push({ m, n: null });
    for (const n of notes.filter((x) => x.afterMessageId === m.id)) items.push({ m: null, n });
  }
  return (
    <ol className="supplier-thread">
      {items.map(({ m, n }) => {
        if (n) {
          return (
            <li key={`n${n.id}`} className="supplier-thread-item">
              <p className={`agent-note${n.kind === "held" ? " held" : ""}`}>{noteWords(n, locale, reader)}</p>
            </li>
          );
        }
        if (!m) return null;
        const day = dayOf(m.at);
        const showDay = day !== lastDay;
        lastDay = day;
        const who =
          m.by === "agent" ? t("sent by Stockvia") : m.by === "owner" ? t("sent by you") : null;
        const state =
          m.status === "paused" ? t("waiting · automatic sending is off")
          : m.status === "prepared" ? t("prepared · not sent yet")
          : m.status === "failed" ? t("not sent")
          : m.channel === "whatsapp" && m.direction === "out" ? t("on WhatsApp") : null;
        return (
          <li key={m.id} className="supplier-thread-item">
            {showDay && <p className="supplier-thread-day">{dayWeek(day, locale)}</p>}
            <div className={`supplier-bubble ${m.direction === "out" ? "out" : "in"}${m.status === "prepared" || m.status === "failed" ? " pending" : ""}${m.status === "paused" ? " paused" : ""}`}>
              {m.text && <p className="thread-text">{m.text}</p>}
              {m.files.map((f) => (
                <div key={f.id} className="supplier-file">
                  {f.kept && f.kind === "photo" ? (
                    <a href={`/owner/suppliers/file/${f.id}`} target="_blank" rel="noreferrer">
                      <img src={`/owner/suppliers/file/${f.id}`} alt={t("Photo from {supplier}", { supplier })} loading="lazy" />
                    </a>
                  ) : f.kept ? (
                    <a className="chip-select line" href={`/owner/suppliers/file/${f.id}`} target="_blank" rel="noreferrer">{f.fileName ?? t("Document")}</a>
                  ) : (
                    <p className="caption">
                      {f.kind === "photo" ? t("Photo") : f.fileName ?? t("Document")} · {f.note ? t(f.note) : ""}
                    </p>
                  )}
                </div>
              ))}
              {!m.text && !m.files.length && <p className="caption">{t("A message Stockvia cannot show (a sticker or a location). Open it in Telegram.")}</p>}
              <span className="supplier-bubble-time">
                {timeOf(m.at, locale)}
                {who && ` · ${who}`}
                {state && ` · ${state}`}
              </span>
              {m.status === "prepared" && m.link && <a className="btn sm" href={m.link} target="_blank" rel="noreferrer">{t("Send it from WhatsApp ›")}</a>}
              {m.status === "failed" && m.failure && <p className="caption supplier-failure">{m.failure}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
