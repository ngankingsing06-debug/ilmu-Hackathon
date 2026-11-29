"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "../icons";
import { rm } from "./format";
import type { Message, Messages, Result } from "./types";
import { useSaves } from "./use-saves";

const KIND: Record<Message["kind"], { title: string; icon: IconName }> = {
  order: { title: "Order", icon: "cart" },
  price: { title: "Price", icon: "chart" },
  return: { title: "Return", icon: "ret" },
};

function what(m: Message) {
  if (m.kind === "order") return `order${m.amount === null ? "" : ` · ${rm(m.amount)}`}`;
  if (m.kind === "price") return `price request${m.amount === null ? "" : ` · asks ${rm(m.amount)} less per unit`}`;
  return `return${m.amount === null ? "" : ` · credit ${rm(m.amount)}`}`;
}

/** How long the Owner stops typing before an edited message is saved. */
const TYPING_PAUSE_MS = 1000;

/** Rows a message needs at phone width (about 36 characters a line), so nothing is hidden. */
const rowsFor = (text: string) => text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 36)), 0);

/** A bottom sheet (DESIGN.md §4): tapping the backdrop or pressing Escape is "Not now"; no default button. */
function Sheet({ label, onDismiss, children }: { label: string; onDismiss: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDismiss();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);
  return (
    <div className="sheet-layer">
      <div className="sheet-backdrop" data-testid="sheet-backdrop" onClick={onDismiss} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label}>
        <span className="sheet-handle" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

type Step = { at: "confirm" } | { at: "message"; index: number } | { at: "ask"; index: number } | null;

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
}: {
  initial: Messages;
  /** The server's limit on a message (screens MAX_MESSAGE_LENGTH). */
  maxLength: number;
  edit: (id: string, text: string) => Promise<Result<Messages>>;
  toggle: (id: string, on: boolean) => Promise<Result<Messages>>;
  markSent: (id: string) => Promise<Result<void>>;
  skip: (id: string) => Promise<Result<void>>;
}) {
  const router = useRouter();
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

  return (
    <>
      {value.messages.length === 0 && (
        <section className="card">
          <p className="body-text">Nothing waiting to be sent tonight.</p>
        </section>
      )}
      {value.messages.map((m) => (
        <section key={m.id} className={`card msg${m.kind === "return" ? " spoiled" : ""}${m.on ? "" : " off"}`} aria-label={`${KIND[m.kind].title} · ${m.supplier}`}>
          <label className="msg-head">
            <span className={`heading with-icon${m.kind === "return" ? " red-ink" : ""}`}>
              <Icon name={KIND[m.kind].icon} size={18} />
              {KIND[m.kind].title} · {m.supplier}
            </span>
            {m.skipped && <span className="chip">Not sent</span>}
            <input type="checkbox" role="switch" className="switch" checked={m.on} onChange={(e) => setOn(m, e.target.checked)} aria-label={`Send the ${KIND[m.kind].title.toLowerCase()} to ${m.supplier}`} />
          </label>
          <p className="caption">{m.note}</p>
          <textarea
            className="msg-text"
            aria-label={`Text of the ${KIND[m.kind].title.toLowerCase()} to ${m.supplier}`}
            value={drafts[m.id] ?? m.text}
            disabled={!m.on}
            rows={Math.min(10, (drafts[m.id] ?? m.text).split("\n").length + 1)}
            onChange={(e) => setDrafts((d) => ({ ...d, [m.id]: e.target.value }))}
            maxLength={maxLength}
            onBlur={() => saveText(m)}
          />
        </section>
      ))}

      <div className="footer">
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
          {saving || pendingEdits ? "Saving…" : `Send ${toSend.length} message${toSend.length === 1 ? "" : "s"}`}
        </button>
      </div>

      {step?.at === "confirm" && (
        <Sheet label={`Send ${queue.length} messages?`} onDismiss={() => setStep(null)}>
          <h2 className="title">
            Send {queue.length} message{queue.length === 1 ? "" : "s"}?
          </h2>
          <p className="body-text muted">
            {value.demo ? (
              <>
                Demo store: the WhatsApp numbers are made up, so nothing opens. You see each message in full and mark it as sent.
              </>
            ) : (
              <>
                WhatsApp opens with each message filled in. <b className="ink">You press send</b> in WhatsApp, from your own number.
              </>
            )}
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
            <Icon name="lock" size={14} /> Nothing is paid here. Payment is only recorded.
          </p>
          <button type="button" className="btn" onClick={() => setStep({ at: "message", index: 0 })}>
            {value.demo ? `Show message 1 of ${queue.length}` : `Open WhatsApp · 1 of ${queue.length}`}
          </button>
          <button type="button" className="btn quiet" onClick={() => setStep(null)}>
            Not now
          </button>
        </Sheet>
      )}

      {current && step && step.at !== "confirm" && (
        <Sheet label={`Message ${step.index + 1} of ${queue.length}`} onDismiss={() => setStep(null)}>
          <p className="caption">
            Message {step.index + 1} of {queue.length} · {current.supplier}
          </p>
          <h2 className="title">{step.at === "ask" ? "Did that message go out?" : value.demo ? "Mark it as sent?" : "Open it in WhatsApp"}</h2>
          <p className="msg-full">{current.text}</p>
          {flowError && (
            <p className="caption red-ink" role="alert">
              {flowError}
            </p>
          )}
          {step.at === "message" && value.demo && (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => answer("sent")}>
                <Icon name="check" stroke={2.4} /> Mark as sent
              </button>
              <button type="button" className="btn quiet" disabled={busy} onClick={() => answer("skip")}>
                Skip this one
              </button>
              <details className="caption">
                <summary>The WhatsApp link (not opened in the demo)</summary>
                <code className="link-text">{current.link}</code>
              </details>
            </>
          )}
          {step.at === "message" && !value.demo && (
            <a className="btn" href={current.link} target="_blank" rel="noopener noreferrer">
              Open WhatsApp · {step.index + 1} of {queue.length}
            </a>
          )}
          {step.at === "ask" && (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => answer("sent")}>
                <Icon name="check" stroke={2.4} /> Sent · open the next one
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => setStep({ at: "message", index: step.index })}>
                Not sent — try again
              </button>
              <div className="pair">
                <button type="button" className="btn quiet" disabled={busy} onClick={() => answer("skip")}>
                  Skip this one
                </button>
                <button type="button" className="btn quiet" disabled={busy} onClick={() => setFlowError("Fixing a number needs Settings, which is not built yet. Skip this one for now.")}>
                  Wrong number
                </button>
              </div>
            </>
          )}
          <p className="caption" style={{ textAlign: "center" }}>
            Skipped messages stay here as &ldquo;Not sent&rdquo;. {done.sent > 0 && `${done.sent} sent so far.`}
          </p>
        </Sheet>
      )}
    </>
  );
}
