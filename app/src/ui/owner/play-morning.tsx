"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Text } from "../language";
import { Icon } from "../icons";

/**
 * Owner Today with nothing received yet (review r4 I-D): the judge can do the morning as staff,
 * or have it played in a few seconds, so the evening shows the return, the checks and the buying.
 */
export function PlayMorning({ play, staffEntry }: { play: () => Promise<{ ok: true } | { ok: false; error: string }>; staffEntry: () => Promise<void> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card black" aria-labelledby="morning-title">
      <h2 className="heading with-icon" id="morning-title">
        <Icon name="truck" size={18} />
        <Text>{"The morning hasn't happened yet"}</Text>
      </h2>
      <p className="on-black-muted" style={{ margin: "6px 0 12px" }}>
        <Text>{"Tonight's page fills from what staff did this morning: the shelf counts, deliveries inspected and damaged packs set aside for return."}</Text>
      </p>
      <p className="on-black-muted" style={{ margin: "0 0 12px" }}>
        {/* Review r3 nit: the morning changes the evening's numbers; say so before it does. */}
        <Text>{"The deliveries it receives go into stock, so tonight's buying list gets shorter: the cream that arrives today is no longer needed."}</Text>
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <button
          type="button"
          className="btn inverse demo-action"
          disabled={busy}
          aria-busy={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const result = await play().catch(() => ({ ok: false as const, error: "Could not reach the shop's server. Try again." }));
            if (!result.ok) setError(result.error);
            setBusy(false);
            // The morning is in: show tonight's page (this card goes away once a delivery is checked).
            if (result.ok) router.refresh();
          }}
        >
          <Text>{busy ? "Playing the morning… a few seconds" : "Play the staff's morning for me"}</Text>
        </button>
        <form onSubmit={() => setBusy(true)} action={staffEntry}>
          <button type="submit" className="btn quiet on-black" disabled={busy} style={{ width: "100%" }}>
            <Text>Do it myself as staff · about 2 min</Text>
          </button>
        </form>
      </div>
      {error && (
        <p className="caption" role="alert" style={{ marginTop: 8 }}>
          <Text>{error}</Text>
        </p>
      )}
    </section>
  );
}
