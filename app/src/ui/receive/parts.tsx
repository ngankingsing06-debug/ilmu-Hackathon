"use client";

import { Text, useLanguage } from "../language";
import Link from "next/link";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { explain } from "../locale";
import { Icon } from "../icons";
import { PhotoView } from "./sample-photo";
import type { Step } from "./types";

const STEP_NAMES = ["Count", "Inspect", "Expiry", "Confirm"] as const;
const STEP_INDEX: Record<Step, number> = { invoice: 0, goods: 1, check: 1, labels: 2, confirm: 3, done: 4 };
/** Where each of the 4 steps in the bar opens, and the step before each screen (2026-12-08: going back). */
const STEP_OPENS: Step[] = ["invoice", "check", "labels", "confirm"];
const STEP_BEFORE: Partial<Record<Step, Step>> = { goods: "invoice", check: "goods", labels: "check", confirm: "labels" };
/** Set by the flow: lets the header take the person back to an earlier step of an open Delivery. */
export const StepNav = createContext<((step: Step) => void) | null>(null);

/** Receiving header (pic/02): close (the Delivery stays a Draft), title, caption, the 4 steps. */
export function ReceiveHeader({ title, subtitle, step, right }: { title: string; subtitle: string; step: Step; right?: ReactNode }) {
  const at = STEP_INDEX[step];
  const go = useContext(StepNav);
  return (
    <>
      <header className="header">
        <Link href="/staff/receive" className="round-btn" aria-label="Close">
          <Icon name="x" />
        </Link>
        <div>
          <h1 className="title"><Text>{title}</Text></h1>
          <p className="caption"><Text>{subtitle}</Text></p>
        </div>
        {right && <div className="right">{right}</div>}
      </header>
      {step !== "done" && (
        <ol className="steps" aria-label="Receiving steps">
          {STEP_NAMES.map((name, i) => (
            <li key={name} aria-current={i === at ? "step" : undefined} className={i < at ? "done" : undefined}>
              {go && i < at
                ? <button type="button" className="step-back" onClick={() => go(STEP_OPENS[i]!)}>{i + 1} · <Text>{name}</Text></button>
                : <>{i + 1} · <Text>{name}</Text></>}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/** "Back", beside a step's Next button (2026-12-08): to the step before, on an open Delivery. Nothing on the first step. */
export function BackButton({ step }: { step: Step }) {
  const go = useContext(StepNav);
  const before = go ? STEP_BEFORE[step] : undefined;
  if (!before) return null;
  return (
    <button type="button" className="btn receiving step-prev" onClick={() => go!(before)}>
      <Icon name="back" /> <Text>{"Back"}</Text>
    </button>
  );
}

/** A photo opened big (pic/03 zoom). Closing it is how a Spot Check counts as "opened". */
export function Lightbox({ photoRef, caption, onClose }: { photoRef: string; caption: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={caption} onClick={onClose}>
      <div className="frame" onClick={(e) => e.stopPropagation()}>
        <div className="pic">
          <PhotoView photoRef={photoRef} />
        </div>
        <p className="caption" style={{ padding: "10px 16px" }}>{caption}</p>
        <button type="button" className="btn" onClick={onClose} autoFocus>
          <Text>{"Close photo"}</Text>
        </button>
      </div>
    </div>
  );
}

export function ErrorLine({ error }: { error: string | null }) {
  const locale = useLanguage();
  if (!error) return null;
  return (
    <p className="caption" role="alert" style={{ color: "var(--red-ink)", textAlign: "center" }}>
      {explain(locale, error)}
    </p>
  );
}
