"use client";

import { Text } from "./language";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Stepper } from "./stepper";
import { UndoBar } from "./undo-bar";
import { useUndoable, type CommitResult } from "./use-undoable";

type Input = { ingredient: string; quantity: number; reason: string; expiryDate: string; operationId: string };

type Props = {
  ingredient: string;
  /** The lot (use-first row) being thrown away: the same ingredient can have lots with different dates. */
  expiryDate: string;
  /** How the lot reads to a person, e.g. "expires Tue 1 Dec": names the lot in labels. */
  lot: string;
  /** "l", "kg" or "pcs": pieces step by 1, the rest by 0.5. */
  unit: string;
  reasons: readonly string[];
  /** Why this person threw this lot away earlier today, as the server remembers it (null: not thrown). */
  thrownReason: string | null;
  throwAway: (input: Input) => Promise<CommitResult>;
  /** The row itself (picture, name, expiry); the Throw away button sits at its right. */
  children: ReactNode;
};

const amount = (n: number, unit: string) => (unit === "pcs" || !unit ? `${n}` : `${n} ${unit}`);

/**
 * "Throw away" on a use-first row (ticket 04): pick how much and why (required), then a 6 s Undo
 * before the Waste is recorded from that row's lot. The amount is frozen at the tap; leaving the
 * screen saves at once. Once saved, the row says so ("Thrown away · Dropped") until it is opened again;
 * the server remembers it too (`thrownReason`), so a reload inside the Undo window keeps it (r6 nit 2).
 */
export function ThrowAway({ ingredient, expiryDate, lot, unit, reasons, thrownReason, throwAway, children }: Props) {
  const step = unit === "pcs" || !unit ? 1 : 0.5;
  const [open, setOpen] = useState(false);
  // Staff never see how much is left (Q27): the stepper has no top; the server refuses too much.
  const [quantity, setQuantity] = useState(step);
  const [reason, setReason] = useState<string | null>(null);
  /** The reason of the last Waste saved from this row on this page. */
  const [justSaved, setSaved] = useState<string | null>(null);
  /** Opened again since: the earlier "Thrown away" line steps aside. */
  const [reopened, setReopened] = useState(false);
  const lastAttempt = useRef<Input | null>(null);
  const saved = justSaved ?? (reopened ? null : thrownReason);
  const router = useRouter();
  const { pending, saving, error, start, undo } = useUndoable(
    async (input: Input) => {
      const result = await throwAway(input);
      if (result === null) {
        setOpen(false);
        setSaved(input.reason);
      }
      return result;
    },
    {
      beacon: (input) => ({ kind: "throwAway", input }),
      onBeaconSettled: () => {
        setOpen(false);
        setSaved(null);
        setReopened(false); // the server's record says whether it was saved
        router.refresh();
      },
    },
  );
  const locked = pending !== null;

  const submit = () => {
    if (!reason) return;
    const previous = lastAttempt.current;
    if (previous && previous.quantity === quantity && previous.reason === reason) {
      start(previous);
      return;
    }
    const operationId = Array.from(crypto.getRandomValues(new Uint32Array(4)), (word) => word.toString(16).padStart(8, "0")).join("");
    const input = { ingredient, quantity, reason, expiryDate, operationId };
    lastAttempt.current = input;
    start(input);
  };

  const row = (
    <div className="row-main">
      {children}
      {!open && (
        <button
          type="button"
          className="btn quiet text-btn"
          aria-label={`Throw away ${ingredient}, ${lot}`}
          onClick={() => {
            setQuantity(step);
            setReason(null);
            lastAttempt.current = null;
            setSaved(null);
            setReopened(true);
            setOpen(true);
          }}
        >
          <Text>{"Throw away"}</Text>
        </button>
      )}
    </div>
  );
  if (!open) {
    return (
      <>
        {row}
        {saved && (
          <p className="caption thrown" role="status">
            <Text>{"Thrown away"}</Text> · <Text>{saved}</Text>
          </p>
        )}
      </>
    );
  }

  return (
    <>
      {row}
      <div className="throw-away" role="group" aria-label={`Throw away ${ingredient}, ${lot}`}>
        <div className="row-main">
          <span className="row-name">How much{unit && unit !== "pcs" ? ` (${unit})` : ""}?</span>
          <Stepper label={`${ingredient} to throw away`} value={quantity} changed={false} disabled={locked} step={step} onChange={setQuantity} />
        </div>
        <fieldset className="reasons" disabled={locked}>
          <legend className="caption">
            <b style={{ color: "var(--black)" }}><Text>{"Why?"}</Text></b> · required
          </legend>
          <div className="chips">
            {reasons.map((r) => (
              <button key={r} type="button" className="chip-select" aria-pressed={reason === r} onClick={() => setReason(r)}>
                <Text>{r}</Text>
              </button>
            ))}
          </div>
        </fieldset>
        {error && (
          <p className="caption" role="alert" style={{ color: "var(--red-ink)" }}>
            {error}
          </p>
        )}
        {pending ? (
          <UndoBar text={`Thrown away · ${ingredient} × ${amount(pending.quantity, unit)}`} onUndo={undo} saving={saving} />
        ) : (
          <div className="pair">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setOpen(false);
                setReopened(false);
              }}
            >
              <Text>{"Cancel"}</Text>
            </button>
            <button type="button" className="btn primary" disabled={!reason || quantity <= 0} onClick={submit}>
              <Text>{"Throw away"}</Text> {amount(quantity, unit)}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
