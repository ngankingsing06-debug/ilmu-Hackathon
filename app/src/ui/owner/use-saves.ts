"use client";

import { useRef, useState } from "react";
import type { Result } from "./types";

/**
 * Saves one after another, in the order the Owner tapped (two quick taps on a stepper must not
 * land in the wrong order). The screen shows the newest answer; an error comes back in words.
 */
export function useSaves<T>(initial: T) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef(0);

  function save(work: () => Promise<Result<T>>) {
    const n = ++latest.current;
    setBusy((b) => b + 1);
    chain.current = chain.current.then(async () => {
      const result = await work().catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
      setBusy((b) => b - 1);
      if (!result.ok) return setError(result.error);
      setError(null);
      // Only the answer to the last tap replaces what the screen shows.
      if (n === latest.current) setValue(result.value);
    });
  }

  return { value, setValue, error, saving: busy > 0, save };
}
