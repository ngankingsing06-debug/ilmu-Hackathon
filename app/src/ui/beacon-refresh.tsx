"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { BEACON_SENT_KEY } from "./use-undoable";

/**
 * After a reload inside an Undo window, the new page was drawn before the beacon's save reached
 * the server (the browser asks for the new page first, then unloads the old one). If the last page
 * sent a beacon moments ago, read the page again once the save has had time to land.
 */
export function BeaconRefresh() {
  const router = useRouter();
  useEffect(() => {
    const sentAt = Number(sessionStorage.getItem(BEACON_SENT_KEY));
    if (!sentAt || Date.now() - sentAt > 15_000) return;
    sessionStorage.removeItem(BEACON_SENT_KEY);
    const timers = [800, 2500].map((ms) => setTimeout(() => router.refresh(), ms));
    return () => timers.forEach(clearTimeout);
  }, [router]);
  return null;
}
