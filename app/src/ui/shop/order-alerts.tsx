"use client";

import { useEffect, useState } from "react";
import { explainShop, translate, type Locale } from "../locale";

type Support = "checking" | "yes" | "install-iphone" | "no";

/**
 * "Tell me when it is ready" on My order (grilling-log Q56): opt-in only, for this order's status only (ready for
 * pickup, on its way), never marketing. Nothing is asked until the customer taps. The browser's subscription goes
 * to the server with the order's token (POST /api/shop/order, action "alerts"); turning off removes it for this
 * order only (the same phone may have other orders). iPhone needs the shop added to the home screen first.
 */
export function OrderAlerts({ locale, token, publicKey, when }: { locale: Locale; token: string; publicKey: string | null; when: "ready" | "on_the_way" }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [support, setSupport] = useState<Support>("checking");
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const ask = async (set: "state" | "on" | "off", subscription: unknown): Promise<{ on?: boolean; reason?: string }> => {
    const response = await fetch("/api/shop/order", {
      method: "POST",
      headers: { "x-order-token": token, "content-type": "application/json" },
      body: JSON.stringify({ action: "alerts", set, subscription, locale }),
    });
    return (await response.json()) as { on?: boolean; reason?: string };
  };

  useEffect(() => {
    const pushable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
    setSupport(pushable ? "yes" : iPhone ? "install-iphone" : "no");
    if (!pushable || !token) return;
    // Already on for this order in this browser? Asked with the browser's own subscription, if it has one.
    navigator.serviceWorker.getRegistration("/").then(async (reg) => {
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub && Notification.permission === "granted") setOn((await ask("state", sub.toJSON())).on === true);
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function turnOn() {
    setBusy(true);
    setNote(null);
    try {
      // Asked inside the tap: Safari only asks from a tap.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setNote(t("Notifications are blocked for this shop on this phone. Allow them in the phone's settings, then try again."));
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const key = Uint8Array.from(atob(publicKey!.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      const answer = await ask("on", sub.toJSON());
      if (answer.on) setOn(true);
      else setNote(answer.reason ? explainShop(locale, answer.reason) : t("This phone could not turn alerts on. Try again."));
    } catch {
      setNote(t("This phone could not turn alerts on. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    const link = `${window.location.origin}/shop/order#${token}`;
    try {
      await navigator.clipboard.writeText(link);
      setNote(t("Order link copied."));
    } catch {
      // No clipboard permission: show it to copy by hand.
      setNote(link);
    }
  }

  async function turnOff() {
    setBusy(true);
    setNote(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) await ask("off", sub.toJSON());
      setOn(false);
    } catch {
      setNote(t("Could not reach the shop's server. Try again."));
    } finally {
      setBusy(false);
    }
  }

  // No keys on the server, or a browser without alerts: say nothing more than the page already does.
  if (publicKey === null || support === "checking" || support === "no") return null;
  const ready = when === "ready";
  return (
    <section className="shop-card shop-alerts" aria-label={t("Order alerts")}>
      {support === "install-iphone" ? (
        <>
          <p className="strong">{t(ready ? "Want a message when it is ready?" : "Want a message when it is on its way?")}</p>
          {/* The home-screen app keeps its own storage, apart from Safari's, so it does not know this order yet: the
              customer carries the link across (review r1 I-7). */}
          <p className="shop-note">{t("On iPhone: copy your order link, then tap Share › Add to Home Screen. Open the shop from the home screen, go to My order, paste the link there and tap this again (iOS 16.4 or later).")}</p>
          <button type="button" className="shop-btn line sm" onClick={copyLink}>{t("Copy my order link")}</button>
        </>
      ) : on ? (
        <>
          <p className="strong">{t(ready ? "We'll tell you on this phone when it is ready ✓" : "We'll tell you on this phone when it is on its way ✓")}</p>
          <p className="shop-note">{t("Only about this order. No ads.")}</p>
          <button type="button" className="shop-btn line sm" disabled={busy} onClick={turnOff}>{t("Turn off")}</button>
        </>
      ) : (
        <>
          <button type="button" className="shop-btn line" disabled={busy} onClick={turnOn}>{t(ready ? "Tell me when it is ready" : "Tell me when it is on its way")}</button>
          <p className="shop-note">{t("Only about this order. No ads. Your phone asks first.")}</p>
        </>
      )}
      {note && <p className="shop-note" role="status">{note}</p>}
    </section>
  );
}
