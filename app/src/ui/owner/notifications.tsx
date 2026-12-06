"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Alerts } from "../../packages/screens/index";
import { alertCopy, alertKey, inventoryChanged } from "../alert-copy";
import { ProductPhoto } from "../product-photo";
import { Icon } from "../icons";
import { useLanguage } from "../language";
import { translate } from "../locale";

type Feed = { scope: string; alerts: Alerts[] };
type History = { known: string[]; read: string[] };

function restore(scope: string): History | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(`stockvia:alerts:v1:${scope}`) ?? "null");
    if (parsed && Array.isArray(parsed.known) && Array.isArray(parsed.read)) return parsed;
  } catch { /* The current tab can still track alerts without storage. */ }
  return null;
}

function persist(scope: string, history: History) {
  try { sessionStorage.setItem(`stockvia:alerts:v1:${scope}`, JSON.stringify(history)); }
  catch { /* The in-memory state remains available. */ }
}

/** Pages where a toast would cover the work (Quotes, a negotiation, Needs you, Messages): alerts wait in the bell. */
export const quietPage = (path: string | null) => /^\/owner\/(quotes|needs-you|messages)(\/|$)/.test(path ?? "");

export function Notifications() {
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  const pathname = usePathname();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const history = useRef<{ scope: string; state: History } | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [read, setRead] = useState<string[]>([]);
  const [toast, setToast] = useState<Alerts[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => { setSlot(document.getElementById("owner-notifications")); }, []);
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    async function refresh() {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch("/api/owner/alerts", { signal: controller.signal, cache: "no-store" });
        if (response.status === 401 || response.redirected) {
          if (!controller.signal.aborted) { setFeed(null); setToast([]); setFailed(true); }
          return;
        }
        if (!response.ok) throw new Error("Unavailable");
        const result: Feed = await response.json();
        if (controller.signal.aborted) return;
        const previous = history.current?.scope === result.scope ? history.current.state : restore(result.scope);
        const keys = result.alerts.map(alertKey);
        const known = new Set(previous?.known);
        const updates = previous ? result.alerts.filter((alert) => !known.has(alertKey(alert))) : [];
        const state = { known: [...new Set([...(previous?.known ?? []), ...keys])].slice(-400), read: previous?.read ?? [] };
        history.current = { scope: result.scope, state };
        persist(result.scope, state);
        setFeed(result);
        setRead(state.read);
        setFailed(false);
        // The purchasing evening's pages keep their screen to themselves: alerts wait in the bell (review r4 nit).
        if (updates.length && !quietPage(pathname)) setToast(updates);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        inFlight = false;
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener(inventoryChanged, refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener(inventoryChanged, refresh);
    };
  }, [pathname]);

  useEffect(() => {
    if (!toast.length) return;
    const timer = window.setTimeout(() => setToast([]), 5_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!slot) return null;
  const alerts = feed?.alerts ?? [];
  const unread = alerts.filter((alert) => !read.includes(alertKey(alert))).length;
  function mark(keys: string[]) {
    if (!history.current) return;
    const { scope, state } = history.current;
    state.read = [...new Set([...state.read, ...keys])].slice(-400);
    setRead(state.read);
    persist(scope, state);
  }

  return createPortal(
    <>
      <button ref={trigger} type="button" className="notify-trigger" aria-label={t("Notifications")} aria-describedby={unread > 0 ? "unread-notifications" : undefined} aria-haspopup="dialog" onClick={() => { setToast([]); dialog.current?.showModal(); }}>
        <Icon name="bell" />
        {unread > 0 && <><span className="notify-badge" aria-hidden="true">{unread}</span><span id="unread-notifications" className="visually-hidden">{t("Unread notifications")} · {unread}</span></>}
      </button>
      <dialog ref={dialog} className="notify-panel" aria-labelledby="notify-title" onClose={() => trigger.current?.focus()} onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
        <div className="notify-content">
          <div className="card-head">
            <h2 id="notify-title" className="heading">{t("Notifications")}</h2>
            <button type="button" className="round-btn" aria-label={t("Close")} onClick={() => dialog.current?.close()}><Icon name="x" /></button>
          </div>
          {failed && <p className="caption" role="status">{t("Notifications could not refresh. Try again shortly.")}</p>}
          {!feed && !failed && <p className="caption" role="status">{t("Loading notifications…")}</p>}
          {feed && alerts.length === 0 && <p className="body-text">{t("No current alerts.")}</p>}
          {unread > 0 && <button type="button" className="btn quiet sm" onClick={() => mark(alerts.map(alertKey))}>{t("Mark all as read")}</button>}
          <ul className="list notify-list">
            {alerts.map((alert) => {
              const key = alertKey(alert);
              const copy = alertCopy(alert, locale);
              return <li key={key} className="row-item">
                <span className="caption">{copy.label}{!read.includes(key) && <span className="notify-unread"> · {t("Unread")}</span>}</span>
                <Link href={alert.href} onClick={() => { mark([key]); dialog.current?.close(); }}>
                  <span><span className="alert-product-photos"><ProductPhoto name={alert.subject} knownOnly />{alert.kind === "bundle" && alert.related && <ProductPhoto name={alert.related} knownOnly />}</span>{copy.title}</span>
                  <Icon name="right" size={16} />
                </Link>
                {copy.summary && <p className="caption">{copy.summary}</p>}
                {copy.detail && copy.detail !== copy.summary && <details className="inline-evidence"><summary>{t("View evidence")}</summary><p className="caption">{copy.detail}</p></details>}
              </li>;
            })}
          </ul>
        </div>
      </dialog>
      {toast.length > 0 && <div className="notify-toast">
        <p role="status"><b>{t("New shop alert")}</b> · {alertCopy(toast[0]!, locale).title}{toast.length > 1 ? ` +${toast.length - 1}` : ""}</p>
        <button type="button" className="btn quiet sm" onClick={() => { setToast([]); dialog.current?.showModal(); }}>{t("View notifications")}</button>
      </div>}
    </>, slot,
  );
}
