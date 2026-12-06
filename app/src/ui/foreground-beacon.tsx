"use client";

import { useEffect } from "react";

const TICK_MS = 5_000;
const SEND_EVERY_MS = 60_000;
/**
 * Time counts while the page is in the foreground (Page Visibility API) and was touched in the last
 * 2 minutes: reading the home page counts, a page left open on a counter all afternoon does not.
 */
const IDLE_MS = 2 * 60_000;

/**
 * "Minutes with Stockvia" (spec, ticket real-shop/04): how long the Owner's pages are in the foreground,
 * sent to /api/owner/minutes every minute and when the page is hidden or closed, so the burden account
 * measures the Owner's real time instead of guessing it.
 */
export function ForegroundBeacon() {
  useEffect(() => {
    let counted = 0;
    let lastTick = Date.now();
    let lastUse = Date.now();
    let lastSend = Date.now();

    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === "visible" && now - lastUse <= IDLE_MS) counted += now - lastTick;
      lastTick = now;
    };
    const send = () => {
      tick();
      lastSend = Date.now();
      const seconds = Math.round(counted / 1000);
      if (seconds < 1) return;
      counted = 0;
      const body = JSON.stringify({ seconds, page: location.pathname });
      // sendBeacon survives the page closing; fetch with keepalive where it is missing.
      if (!navigator.sendBeacon?.("/api/owner/minutes", body)) {
        void fetch("/api/owner/minutes", { method: "POST", body, keepalive: true }).catch(() => {});
      }
    };
    const used = () => {
      tick();
      lastUse = Date.now();
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") send();
      else {
        // Back in the foreground: the time away was not Stockvia time.
        lastTick = Date.now();
        lastUse = Date.now();
      }
    };
    const timer = setInterval(() => {
      tick();
      if (Date.now() - lastSend >= SEND_EVERY_MS) send();
    }, TICK_MS);
    const inputs = ["pointerdown", "keydown", "scroll", "touchstart"];
    for (const e of inputs) window.addEventListener(e, used, { passive: true, capture: true });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", send);
    return () => {
      send();
      clearInterval(timer);
      for (const e of inputs) window.removeEventListener(e, used, { capture: true });
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", send);
    };
  }, []);
  return null;
}
