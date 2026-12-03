"use client";

import { useEffect, useRef, useState } from "react";
import type { Result } from "./types";

let pending: Promise<boolean> | undefined;
export const pendingOwnerSave = () => pending;

/**
 * Saves one after another, in the order the Owner tapped (two quick taps on a stepper must not
 * land in the wrong order). The screen shows the newest answer; an error comes back in words.
 */
export function useSaves<T>(initial: T) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const committed = useRef(initial);
  const latest = useRef(0);

  useEffect(() => {
    if (busy === 0) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  function save(work: () => Promise<Result<T>>) {
    const n = ++latest.current;
    setBusy((b) => b + 1);
    chain.current = chain.current.then(async () => {
      const result = await work().catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
      setBusy((b) => b - 1);
      if (!result.ok) {
        setError(result.error);
        if (n === latest.current) setValue(committed.current);
        return false;
      }
      committed.current = result.value;
      setError(null);
      // Only the answer to the last tap replaces what the screen shows.
      if (n === latest.current) setValue(result.value);
      return true;
    });
    const scheduled = chain.current;
    pending = scheduled;
    void scheduled.then(() => { if (pending === scheduled) pending = undefined; });
  }

  return { value, setValue, error, saving: busy > 0, save };
}
