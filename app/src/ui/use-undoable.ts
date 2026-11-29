"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export const UNDO_MS = 6000;
/** Where a page that is going away sends its waiting commit (src/app/api/commit/route.ts). */
export const COMMIT_BEACON_URL = "/api/commit";
/** sessionStorage: when the last beacon went out (ui/beacon-refresh reads it on the next page). */
export const BEACON_SENT_KEY = "rp-beacon-sent";

/** What a commit answers: null when saved, else the words to show. */
export type CommitResult = string | null;

/**
 * The 6 s Undo window (DESIGN.md §4) in one place, for every screen that has it.
 * - The value is frozen when the person taps (`start`): what the Undo bar says is what gets saved.
 * - Leaving the screen inside the app commits at once (unmount).
 * - A reload, a typed address, a closed tab or the phone switching apps (`pagehide`, hidden page)
 *   would cut a normal request short, so the waiting value goes out as a beacon instead: `beacon`
 *   turns it into the body of the commit route. Without one the hook falls back to a normal commit.
 *   If the page comes back (the phone returns to the browser), `onBeaconSettled` reloads what the
 *   server now holds, since the beacon's answer never reaches the page.
 * - Once a commit is on its way, Undo is over (`saving`): pressing it then could not stop the save.
 * - Callers lock their inputs while `pending` is set.
 */
export function useUndoable<T>(commit: (value: T) => Promise<CommitResult>, options: { beacon?: (value: T) => unknown; onBeaconSettled?: () => void; ms?: number } = {}) {
  const ms = options.ms ?? UNDO_MS;
  const [pending, setPending] = useState<T | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef<{ value: T; timer: ReturnType<typeof setTimeout> } | null>(null);
  const commitRef = useRef(commit);
  const beaconRef = useRef(options.beacon);
  const settledRef = useRef(options.onBeaconSettled);
  const beaconOut = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    commitRef.current = commit;
    beaconRef.current = options.beacon;
    settledRef.current = options.onBeaconSettled;
  });

  const take = () => {
    const p = live.current;
    if (p) clearTimeout(p.timer);
    live.current = null;
    return p;
  };

  const flush = useCallback(async () => {
    const p = take();
    if (!p) return;
    if (mounted.current) setSaving(true);
    let result: CommitResult;
    try {
      result = await commitRef.current(p.value);
    } catch {
      result = "Could not save. Check the connection and try again.";
    }
    if (!mounted.current) return;
    setError(result);
    setSaving(false);
    setPending(null);
  }, []);

  /** The page is going away: hand the waiting value to the browser, which sends it even after unload. */
  const send = useCallback(() => {
    const toBody = beaconRef.current;
    if (!live.current) return;
    if (!toBody || typeof navigator === "undefined" || !navigator.sendBeacon) return void flush();
    const p = take()!;
    const sent = navigator.sendBeacon(COMMIT_BEACON_URL, new Blob([JSON.stringify(toBody(p.value))], { type: "application/json" }));
    if (!sent) {
      live.current = p; // the browser refused (too big, or offline): try the normal way
      return void flush();
    }
    beaconOut.current = true;
    try {
      sessionStorage.setItem(BEACON_SENT_KEY, String(Date.now()));
    } catch {
      // private mode without storage: the page still saved, it may just show the old state once
    }
    if (mounted.current) setSaving(true);
  }, [flush]);

  const start = useCallback(
    (value: T) => {
      if (live.current) void flush();
      setError(null);
      setPending(value);
      live.current = { value, timer: setTimeout(() => void flush(), ms) };
    },
    [flush, ms],
  );

  const undo = useCallback(() => {
    if (!take()) return; // already saving: too late to undo
    setPending(null);
  }, []);

  useEffect(() => {
    mounted.current = true;
    const onHidden = () => {
      if (document.visibilityState === "hidden") return send();
      if (!beaconOut.current) return;
      beaconOut.current = false;
      setSaving(false);
      setPending(null);
      settledRef.current?.();
    };
    window.addEventListener("pagehide", send);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", send);
      document.removeEventListener("visibilitychange", onHidden);
      mounted.current = false;
      void flush();
    };
  }, [flush, send]);

  return { pending, saving, error, start, undo, flush };
}
