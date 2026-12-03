"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Commands, ReadResult, RetailSession } from "../../retail/contracts";
import type { NoticePreferences, RetailNotice } from "../../retail/notification-contracts";
import { RetailApiError, type RetailService } from "../../retail/service";
import { useLanguage } from "./i18n";
import { hashRecord, optimizationHref, sectionFrom } from "./navigation";
import { purchasingHref } from "./procurement";
import { Empty, Glyph, Modal, Panel, Tag } from "./view";

const noPopups: NoticePreferences = { popups: "off" };
const severity = { critical: 0, warning: 1, info: 2 };
export type NoticeContext = {
  feed?: ReadResult<"notifications">;
  currentAlerts?: RetailNotice[];
  alert?: RetailNotice;
  closeAlert?: () => void;
  preferences: NoticePreferences;
  currency: string;
  timeZone: string;
  sample?: boolean;
  error?: string;
  loading?: boolean;
  working?: boolean;
  settings?: boolean;
  preferencesError?: boolean;
  retryPreferences?: () => void;
  canOpen: (path: string) => boolean;
  update?: (id: string, action: "read" | "dismiss") => Promise<boolean>;
  savePreferences?: (value: NoticePreferences) => Promise<boolean>;
  refresh?: () => void;
  older?: () => Promise<void>;
};
const context = createContext<NoticeContext | undefined>(undefined);

function targetHref(target: RetailNotice["target"]) {
  if (!target) return;
  switch (target.kind) {
    case "replenishment": return purchasingHref("planning", target.productId);
    case "optimization": return optimizationHref(target.productId, target.batchId);
    case "order": return hashRecord("orders", target.id);
    case "plan": return purchasingHref("approval", target.id);
    case "supplier": return hashRecord("suppliers", target.id);
    case "batch": return hashRecord("inventory", `batch:${target.id}`);
    case "integration": return hashRecord("settings", "integrations");
  }
}

function targetLabel(target: RetailNotice["target"]) {
  if (target?.kind === "plan") return "View recommended purchase plan";
  if (target?.kind === "optimization") return "Review recommendation";
  return "Open related record";
}

type NoticeWrites = <C extends "updateNotification" | "saveNotificationPreferences">(name: C, data: Commands[C]) => Promise<unknown>;
export function LiveNotifications({ service, session, submit, revision, onUnauthorized, children }: {
  service: RetailService; session: RetailSession; submit: NoticeWrites; revision: number; onUnauthorized: () => void; children: ReactNode;
}) {
  const { locale } = useLanguage();
  const enabled = session.actions.includes("viewNotifications");
  const maySetPreferences = session.actions.includes("saveNotificationPreferences");
  const [feed, setFeed] = useState<ReadResult<"notifications">>();
  const [history, setHistory] = useState<RetailNotice[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [preferences, setPreferences] = useState(noPopups);
  const [preferencesError, setPreferencesError] = useState(false);
  const [preferencesAttempt, retryPreferences] = useState(0);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const loadingOlder = useRef(false);
  const lock = useRef(false);
  const [working, setWorking] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active: AbortController | undefined;
    const poll = () => {
      if (document.hidden || active) return;
      const request = new AbortController();
      active = request;
      void service.read("notifications", { limit: 25 }, request.signal).then((result) => {
        if (!request.signal.aborted) { setFeed(result); setError(""); }
      }, (failure: Error) => {
        if (request.signal.aborted) return;
        if (failure instanceof RetailApiError && failure.status === 401) onUnauthorized();
        if (failure instanceof RetailApiError && failure.status === 403) { setFeed(undefined); setHistory([]); }
        setError(failure.message);
      }).finally(() => { if (active === request) active = undefined; });
    };
    poll();
    const timer = window.setInterval(poll, 30_000);
    document.addEventListener("visibilitychange", poll);
    return () => { active?.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", poll); };
  }, [attempt, enabled, locale, revision, service, onUnauthorized]);
  useEffect(() => {
    if (!enabled) return;
    const request = new AbortController();
    void service.read("notificationPreferences", {}, request.signal).then((result) => {
      if (!request.signal.aborted) setPreferences(result);
      if (!request.signal.aborted) setPreferencesError(false);
    }).catch((failure: unknown) => {
      if (request.signal.aborted) return;
      if (failure instanceof RetailApiError && failure.status === 401) onUnauthorized();
      setPreferencesError(true);
    });
    return () => request.abort();
  }, [enabled, service, preferencesAttempt, onUnauthorized]);
  const combined = feed && { ...feed, nextCursor: cursor === undefined ? feed.nextCursor : cursor,
    items: [...new Map([...history, ...feed.items].map((item) => [item.id, item])).values()] };
  const refresh = () => setAttempt((value) => value + 1);

  async function mutate(run: () => Promise<unknown>, after: () => void) {
    if (lock.current) return false;
    lock.current = true;
    setWorking(true);
    try {
      if (!await run()) return false;
      after();
      return true;
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  const value: NoticeContext = {
    feed: combined, currentAlerts: feed?.items, preferences, currency: session.workspace.currency, timeZone: session.workspace.timeZone, error, loading: !feed && !error, working, refresh,
    settings: session.sections.includes("settings"), preferencesError,
    retryPreferences: () => retryPreferences((value) => value + 1),
    canOpen: (path) => { const { section } = sectionFrom(path); return !!section && session.sections.includes(section); },
    update: session.actions.includes("updateNotification") ? async (id, action) => {
      const item = combined?.items.find((record) => record.id === id);
      if (!item) return false;
      return mutate(() => submit("updateNotification", { id, version: item.version, action }), () => {
        const update = (record: RetailNotice) => record.id === id ? { ...record, read: true, dismissed: record.dismissed || action === "dismiss" } : record;
        setHistory((old) => old.map(update));
        setFeed((old) => old && { ...old, unreadCount: Math.max(0, old.unreadCount - Number(!item.read && !item.dismissed)), items: old.items.map(update) });
        refresh();
      });
    } : undefined,
    savePreferences: maySetPreferences ? (next) => mutate(() => submit("saveNotificationPreferences", next), () => setPreferences(next)) : undefined,
    older: combined?.nextCursor ? async () => {
      if (loadingOlder.current) return;
      loadingOlder.current = true;
      setWorking(true);
      try {
        const page = await service.read("notifications", { cursor: combined.nextCursor ?? undefined, limit: 25 });
        setCursor(page.nextCursor);
        setHistory((old) => [...old, ...page.items]);
        setError("");
      } catch (failure) {
        if (failure instanceof RetailApiError && failure.status === 401) onUnauthorized();
        if (failure instanceof RetailApiError && failure.status === 403) setHistory([]);
        setError(failure instanceof Error ? failure.message : "Could not load older notifications.");
      } finally {
        loadingOlder.current = false;
        setWorking(false);
      }
    } : undefined,
  };
  return enabled ? <NoticeProvider value={value}>{children}</NoticeProvider> : children;
}

export function NoticeProvider({ value, children }: { value: NoticeContext; children: ReactNode }) {
  const seen = useRef<Map<string, number> | undefined>(undefined);
  const [alert, setAlert] = useState<RetailNotice>();
  const { feed, preferences } = value;
  const records = value.currentAlerts ?? feed?.items;
  useEffect(() => {
    if (!records) return;
    const old = seen.current;
    const next = new Map(old);
    const fresh = records.filter((item) => item.alertVersion > (old?.get(item.id) ?? -1));
    for (const item of records) next.set(item.id, Math.max(item.alertVersion, next.get(item.id) ?? -1));
    seen.current = next;
    if (!old || preferences.popups === "off") return;
    const first = fresh.filter((item) => !item.read && !item.dismissed && item.status !== "resolved" &&
      (item.severity === "critical" || preferences.popups === "important" && item.severity === "warning"))
      .sort((a, b) => severity[a.severity] - severity[b.severity])[0];
    if (first) setAlert(first);
  }, [records, preferences.popups]);
  useEffect(() => {
    if (!alert || alert.severity === "critical") return;
    const timer = window.setTimeout(() => setAlert(undefined), 10_000);
    return () => window.clearTimeout(timer);
  }, [alert]);
  const visibleAlert = alert && preferences.popups !== "off" && (preferences.popups !== "critical" || alert.severity === "critical")
    ? records?.find((item) => item.id === alert.id && item.alertVersion === alert.alertVersion && !item.read && !item.dismissed && item.status !== "resolved")
    : undefined;
  return <context.Provider value={{ ...value, alert: visibleAlert, closeAlert: () => setAlert(undefined) }}>{children}</context.Provider>;
}

export function NotificationPopup() {
  const store = useContext(context);
  const { t } = useLanguage();
  if (!store) return null;
  const { alert, closeAlert } = store;
  const path = targetHref(alert?.target);
  return <div className="rp-notice-popups" aria-live="polite">
    {alert && <div className="rp-notice-popup" data-severity={alert.severity}>
      <Glyph name="alert" /><div><strong>{t(alert.title)}</strong><p>{alert.product?.name ?? t(alert.reason)}</p>
        {path && store.canOpen(path) && <a className="rp-inline-link" href={path} onClick={closeAlert}>{t(targetLabel(alert.target))}</a>}</div>
      <button type="button" className="rp-icon-btn" aria-label={t("Close notification preview")} onClick={closeAlert}><Glyph name="close" /></button>
    </div>}
  </div>;
}

const filters = ["all", "unread", "action", "history"] as const;
const filterLabels = { all: "All notifications", unread: "Unread", action: "Needs action", history: "History" };
const states = { pending: "Pending", "action-required": "Action required", "in-progress": "In progress", resolved: "Resolved" };
const categories = { inventory: "Inventory", purchasing: "Purchasing", supplier: "Suppliers", payment: "Payment", delivery: "Delivery", integration: "Integrations" } as const;

export function NotificationBell() {
  const store = useContext(context);
  const { t, locale } = useLanguage();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<(typeof filters)[number]>("all");
  const [category, setCategory] = useState<keyof typeof categories | "">("");
  if (!store) return null;
  const { feed, update } = store;
  const unread = feed?.unreadCount ?? 0;
  const displayed = feed?.items.filter((item) => {
    if (category && item.category !== category) return false;
    if (filter === "history") return item.dismissed || item.status === "resolved";
    if (filter === "action") return item.status !== "resolved";
    if (item.dismissed) return false;
    if (filter === "unread") return !item.read;
    return true;
  }).sort((a, b) => severity[a.severity] - severity[b.severity] || b.createdAt.localeCompare(a.createdAt));
  const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: store.timeZone });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: store.currency });
  return <>
    <button type="button" className="rp-icon-btn rp-notice-bell" aria-label={unread ? t("Notifications, {0} unread", [unread]) : t("Notifications")} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Glyph name="bell" size={19} />{unread > 0 && <span aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <Modal title={t("Notifications")} description={store.sample ? t("Calculated from the current sample session.") : t("Updates while this workspace is open.")} onClose={() => setOpen(false)}>
      <div className="rp-notice-toolbar">
        <label className="rp-field">{t("View notifications")}<select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
          {filters.map((item) => <option key={item} value={item}>{t(filterLabels[item])}</option>)}
        </select></label>
        <label className="rp-field">{t("Category")}<select value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>
          <option value="">{t("All categories")}</option>{Object.entries(categories).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
        </select></label>
        {store.settings && <a className="rp-inline-link" href="#settings/notifications" onClick={() => setOpen(false)}>{t("Notification preferences")}</a>}
      </div>
      {store.loading && <p role="status">{t("Loading notifications…")}</p>}
      {store.error && <div className="rp-actions"><p className="rp-inline-error" role="alert">{t(store.error)}</p><button type="button" className="rp-btn rp-outline" onClick={store.refresh}>{t("Retry")}</button></div>}
      {displayed?.length ? <ul className="rp-notice-list">{displayed.map((item) => {
        const path = targetHref(item.target);
        return <li key={item.id} data-severity={item.severity}>
          <div className="rp-notice-line"><strong>{t(item.title)}</strong><Tag tone={item.severity === "critical" ? "red" : item.severity === "warning" ? "amber" : "neutral"}>{t({ critical: "Critical", warning: "Warning", info: "Information" }[item.severity])}</Tag></div>
          <div className="rp-notice-line"><span>{t(categories[item.category])} · {timestamp.format(new Date(item.createdAt))}</span><Tag>{t(states[item.status])}</Tag>
            {item.dismissed && <Tag>{t("Dismissed")}</Tag>}<Tag>{t(item.read ? "Read" : "Unread")}</Tag></div>
          {item.product && <b translate="no">{[item.product.name, item.product.sku, item.product.packaging, item.product.batch].filter(Boolean).join(" · ")}</b>}
          <p>{t(store.sample && item.status === "resolved" ? "Latest sample records show that this issue is resolved." : item.reason)}</p>{item.impact && <p>{t(item.impact)}</p>}
          {item.lossExposure !== undefined && <p>{t("Estimated loss exposure", [])} <strong>{money.format(item.lossExposure)}</strong></p>}
          {item.recommendation && <p className="rp-muted">{t(item.recommendation)}</p>}
          <div className="rp-actions">
            {path && store.canOpen(path) && <a href={path} className="rp-btn rp-primary" onClick={() => setOpen(false)}>{t(targetLabel(item.target))}</a>}
            {update && !item.read && <button type="button" disabled={store.working} className="rp-btn rp-outline" onClick={() => void update(item.id, "read")}>{t("Mark as read")}</button>}
            {update && !item.dismissed && <button type="button" disabled={store.working} className="rp-btn rp-outline" onClick={() => void update(item.id, "dismiss")}>{t("Dismiss")}</button>}
          </div>
        </li>;
      })}</ul> : feed && <Empty title={t("No notifications in this view")} />}
      {store.older && <button type="button" disabled={store.working} className="rp-btn rp-outline" onClick={() => void store.older?.()}>{t("Load older notifications")}</button>}
    </Modal>}
  </>;
}

export function NotificationPreferences() {
  const store = useContext(context);
  const { t } = useLanguage();
  const [feedback, setFeedback] = useState("");
  return <Panel title={t("Notification preferences")}>
    {store?.preferencesError ? <div className="rp-actions"><p role="alert">{t("Could not load notification preferences.")}</p>
      <button type="button" className="rp-btn rp-outline" onClick={store.retryPreferences}>{t("Retry")}</button></div>
    : store?.savePreferences ? <div className="rp-stack"><label className="rp-field">{t("Pop-up alerts")}<select disabled={store.working} value={store.preferences.popups} onChange={(event) => {
      setFeedback("");
      const value = event.target.value as NoticePreferences["popups"];
      void store.savePreferences?.({ popups: value }).then((ok) => setFeedback(ok ? "Notification preferences saved." : "Could not save notification preferences."));
    }}><option value="important">{t("Important and critical")}</option><option value="critical">{t("Critical only")}</option><option value="off">{t("Off")}</option></select></label>
      <p role="status">{t(feedback)}</p></div> : <Empty title={t("Notification preferences unavailable")} description={t("A connected notification service and account permission are required.")} />}
  </Panel>;
}

export function NotificationPriorities() {
  const store = useContext(context);
  const { t } = useLanguage();
  const priorities = store?.feed?.items.filter((item) => !item.dismissed && item.status !== "resolved" && item.severity !== "info")
    .sort((a, b) => severity[a.severity] - severity[b.severity]).slice(0, 3);
  if (!priorities?.length) return null;
  return <ul className="rp-notice-priorities" aria-label={t("Action required")}>{priorities.map((item) => {
    const path = targetHref(item.target);
    const summary = <div><div className="rp-priority-title"><strong>{t(item.title)}</strong><Tag tone={item.severity === "critical" ? "red" : "amber"}>{t(item.severity === "critical" ? "Critical" : "Warning")}</Tag></div><p>{item.product?.name ?? t(item.reason)}</p></div>;
    return <li key={item.id}>{path && store?.canOpen(path)
      ? <a className="rp-priority-link" href={path}>{summary}<span>{t(targetLabel(item.target))}<Glyph name="chevron" size={14} /></span></a>
      : summary}</li>;
  })}</ul>;
}
