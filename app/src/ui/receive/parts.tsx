"use client";

import { Text, useLanguage } from "../language";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { explain } from "../locale";
import { Icon } from "../icons";
import { PhotoView } from "./sample-photo";
import type { Step } from "./types";

const STEP_NAMES = ["Count", "Inspect", "Expiry", "Confirm"] as const;
const STEP_INDEX: Record<Step, number> = { invoice: 0, goods: 1, check: 1, labels: 2, confirm: 3, done: 4 };

/** Receiving header (pic/02): close (the Delivery stays a Draft), title, caption, the 4 steps. */
export function ReceiveHeader({ title, subtitle, step, right }: { title: string; subtitle: string; step: Step; right?: ReactNode }) {
  const at = STEP_INDEX[step];
  return (
    <>
      <header className="header">
        <Link href="/staff/receive" className="round-btn" aria-label="Close. This Delivery stays saved as a draft">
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
              {i + 1} · <Text>{name}</Text>
            </li>
          ))}
        </ol>
      )}
    </>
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
