"use client";

/**
 * ILMU's cursor (grilling-log Q60, design pic/ilmu-agent/): an arrow tagged ILMU that moves to the real button
 * a recipe works on, rings it in gold, shows its click, and rests there with a note when the Owner must act.
 * On a touch screen the arrow is drawn as a tap mark. It never moves faster than the eye can follow.
 */
import { useEffect, useRef, useState } from "react";

const MOVE_MS = 650;

/** Waits `ms`, or less if the task is stopped. */
export function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { window.clearTimeout(timer); resolve(); }, { once: true });
  });
}

/** The first element with this mark that is on screen (a phone hides the desktop rail, for example). */
export function visibleMark(mark: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-ilmu="${CSS.escape(mark)}"]`)) {
    if (el.getClientRects().length && getComputedStyle(el).visibility !== "hidden") return el;
  }
  return null;
}

/** Looks for the mark for up to `seconds` (a page still loading, a preview still coming). */
export async function findMark(mark: string, seconds: number, signal: AbortSignal): Promise<HTMLElement | null> {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const el = visibleMark(mark);
    if (el || signal.aborted || Date.now() > until) return el;
    await pause(150, signal);
  }
}

type View = { x: number; y: number; shown: boolean; ripple: number; note: string | null };

const pointOf = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + Math.min(r.width * 0.72, r.width - 10), y: r.top + Math.min(r.height * 0.62, r.height - 6) };
};

export function useIlmuCursor() {
  const [view, setView] = useState<View>({ x: 0, y: 0, shown: false, ripple: 0, note: null });
  const target = useRef<HTMLElement | null>(null);
  const shown = useRef(false);

  function ring(el: HTMLElement | null) {
    target.current?.removeAttribute("data-ilmu-ring");
    target.current = el;
    el?.setAttribute("data-ilmu-ring", "");
  }

  // Stay on the button while the page scrolls or resizes.
  useEffect(() => {
    if (!view.shown) return;
    const follow = () => {
      const el = target.current;
      if (el?.isConnected) setView((v) => ({ ...v, ...pointOf(el) }));
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [view.shown]);

  useEffect(() => () => ring(null), []);

  async function moveTo(el: HTMLElement, note: string | null, signal: AbortSignal) {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    await pause(380, signal);
    if (!shown.current) {
      // Come in from the ILMU panel's edge (or the bottom of a phone), not from nowhere.
      const panel = document.querySelector(".ilmu-panel")?.getBoundingClientRect();
      setView((v) => ({ ...v, shown: true, x: panel ? panel.left - 30 : window.innerWidth / 2, y: panel ? window.innerHeight / 2 : window.innerHeight - 40 }));
      await pause(40, signal);
    }
    shown.current = true;
    ring(el);
    setView((v) => ({ ...v, shown: true, note, ...pointOf(el) }));
    await pause(MOVE_MS + 60, signal);
  }

  async function click(signal: AbortSignal) {
    setView((v) => ({ ...v, ripple: v.ripple + 1 }));
    await pause(280, signal);
  }

  function hide() {
    ring(null);
    shown.current = false;
    setView((v) => ({ ...v, shown: false, note: null }));
  }

  const panelEdge = typeof document === "undefined" ? 0 : document.querySelector(".ilmu-panel")?.getBoundingClientRect().left ?? window.innerWidth;
  const noteLeft = Math.max(12, Math.min(view.x - 34, panelEdge - 324));
  const noteTop = typeof window !== "undefined" && view.y > window.innerHeight - 190 ? view.y - 168 : view.y + 34;

  const layer = view.shown ? (
    <>
      <div className="ilmu-cursor" aria-hidden="true" style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
        <svg className="ilmu-cursor-arrow" width="26" height="30" viewBox="0 0 26 30"><path d="M2 2 L2 24 L8 18.5 L12.5 28 L17 26 L12.7 16.8 L21 16.5 Z" /></svg>
        <span className="ilmu-cursor-tap" />
        <span className="ilmu-cursor-tag"><i />ILMU</span>
      </div>
      {view.ripple > 0 && <span key={view.ripple} className="ilmu-ripple" aria-hidden="true" style={{ left: view.x, top: view.y }} />}
      {view.note && <div className="ilmu-callout" role="status" style={{ left: noteLeft, top: noteTop }}><b>ILMU</b><span>{view.note}</span></div>}
    </>
  ) : null;

  return { layer, moveTo, click, hide };
}
