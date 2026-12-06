"use client";
import "./alerts.css";
import { useEffect, useState } from "react";
import { translate, type Locale } from "./locale";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * "Turn on morning alerts" (Owner) / "Turn on order alerts" (Staff), ticket real-shop/13. Registers the
 * service worker (public/sw.js), asks the phone for permission, subscribes with the server's VAPID key and
 * hands the subscription to the server. On an iPhone the alerts need the installed app (Add to Home Screen,
 * iOS 16.4+): the Safari tab has no push, so it says how to install instead.
 */
export function PushAlerts({ locale, audience, publicKey, on: initiallyOn, subscribe, unsubscribe, test }: {
  locale: Locale;
  audience: "owner" | "staff";
  publicKey: string | null;
  on: boolean;
  subscribe: (subscription: unknown) => Promise<Result<{ on: true }>>;
  unsubscribe: () => Promise<Result<{ on: false }>>;
  test: () => Promise<Result<{ delivered: number }>>;
}) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [support, setSupport] = useState<"checking" | "yes" | "install-iphone" | "no">("checking");
  const [on, setOn] = useState(initiallyOn);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const pushable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
    setSupport(pushable ? "yes" : iPhone ? "install-iphone" : "no");
    if (!pushable) return;
    // The server's row says on, but this browser lost its subscription (permission reset, data cleared): off.
    navigator.serviceWorker.getRegistration("/").then(async (reg) => {
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (!sub) setOn(false);
    }).catch(() => undefined);
  }, []);

  async function turnOn() {
    setBusy(true);
    setNote(null);
    try {
      // Asked first, inside the tap: Safari only asks from a tap.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setNote(t("Alerts are blocked for Stockvia on this phone. Allow notifications in the phone's settings, then try again."));
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const key = Uint8Array.from(atob(publicKey!.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      const result = await subscribe(sub.toJSON());
      if (result.ok) setOn(true);
      else setNote(result.error);
    } catch {
      setNote(t("This phone could not turn alerts on. Try again, or open Stockvia from the home screen."));
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setNote(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      await (await reg?.pushManager.getSubscription())?.unsubscribe();
      const result = await unsubscribe();
      if (result.ok) setOn(false);
      else setNote(result.error);
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setNote(null);
    const result = await test();
    setNote(result.ok ? t("Test alert sent: it should show on this phone in a few seconds.") : result.error);
    if (!result.ok) setOn(false);
    setBusy(false);
  }

  const what = audience === "owner" ? t("The morning line arrives here at 7:30 each day.") : t("New online orders show on this phone.");
  if (publicKey === null) return <p className="caption push-alerts">{t("Phone alerts are not set up on this server yet.")}</p>;
  if (support === "checking") return <p className="caption push-alerts" aria-busy="true">{what}</p>;
  if (support === "install-iphone") {
    return (
      <p className="caption push-alerts" role="note">
        {t("On iPhone: tap Share, then Add to Home Screen, and open Stockvia from the home screen to turn alerts on (iOS 16.4 or later).")}
      </p>
    );
  }
  if (support === "no") return <p className="caption push-alerts">{t("This browser cannot show alerts.")}</p>;
  return (
    <div className="push-alerts">
      {on ? (
        <>
          <p className="caption">
            <b>{audience === "owner" ? t("Morning alerts are on for this phone") : t("Order alerts are on for this phone")}</b> · {what}
          </p>
          <div className="push-alerts-btns">
            <button type="button" className="btn sm" disabled={busy} onClick={sendTest}>{t("Send a test alert")}</button>
            <button type="button" className="btn sm quiet" disabled={busy} onClick={turnOff}>{t("Turn off")}</button>
          </div>
        </>
      ) : (
        <>
          {/* On the Owner's morning card "Open the list" is the main action; on the Staff page this is the only one. */}
          <button type="button" className={audience === "owner" ? "btn sm" : "btn sm primary"} disabled={busy} onClick={turnOn}>
            {audience === "owner" ? t("Turn on morning alerts") : t("Turn on order alerts")}
          </button>
          <p className="caption">{what}</p>
        </>
      )}
      {note && <p className="caption push-alerts-note" role="status">{note}</p>}
    </div>
  );
}
