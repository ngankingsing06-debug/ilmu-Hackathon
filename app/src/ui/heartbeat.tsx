"use client";

import { useEffect } from "react";

const EVERY_MS = 30_000;
/** A page left open without a touch for this long stops holding a sample bakery for its visitor. */
const ACTIVE_MS = 10 * 60_000;

/**
 * While the page is visible and was used in the last 10 minutes, tell the server every 30 s that
 * the visitor is still here (src/app/api/heartbeat). A judge reading the Sell-out card for five
 * minutes keeps their sample bakery; a tab forgotten in the background lets it go to someone else.
 */
export function Heartbeat() {
  useEffect(() => {
    let lastUse = Date.now();
    const used = () => {
      lastUse = Date.now();
    };
    const beat = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastUse > ACTIVE_MS) return;
      void fetch("/api/heartbeat", { method: "POST" }).catch(() => {});
    };
    const timer = setInterval(beat, EVERY_MS);
    for (const e of ["pointerdown", "keydown", "scroll"]) window.addEventListener(e, used, { passive: true, capture: true });
    return () => {
      clearInterval(timer);
      for (const e of ["pointerdown", "keydown", "scroll"]) window.removeEventListener(e, used, { capture: true });
    };
  }, []);
  return null;
}
