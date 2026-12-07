"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * A printed sheet's words, made to fit (counter-QR review r1: a long shop name pushed the last lines off the paper):
 * while the content is taller than the box, the text shrinks a step (CSS variable --fit, at least 0.55) and the QR code,
 * sized without it, keeps its size. Measured again when the fonts arrive, when the words change and before printing.
 * `start` is the size without JavaScript (review r2: the sample shop's sheet ran 4.5 mm off the paper at 1).
 */
export function FitSheet({ className, start = 1, children }: { className: string; start?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // Content reaching into the padding is too tall as well: that padding is the margin a printer cannot reach, and
    // scrollHeight does not show it (the first fit left 6.9 mm at the bottom of an A4).
    const tooTall = () => {
      const first = el.firstElementChild;
      const last = el.lastElementChild;
      if (!first || !last) return false;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      // A line cut short (the shop's name stops at two lines with "…") counts too: its box does not grow (review r2).
      const cut = [...el.querySelectorAll("p, h2")].some((p) => p.scrollHeight > p.clientHeight + 1);
      return cut
        || first.getBoundingClientRect().top < box.top + parseFloat(style.paddingTop) - 0.5
        || last.getBoundingClientRect().bottom > box.bottom - parseFloat(style.paddingBottom) + 0.5;
    };
    const fit = () => {
      let scale = 1;
      el.style.setProperty("--fit", "1");
      while (tooTall() && scale > 0.55) {
        scale = Math.round((scale - 0.03) * 100) / 100;
        el.style.setProperty("--fit", String(scale));
      }
    };
    fit();
    void document.fonts?.ready.then(fit);
    const words = new MutationObserver(fit);
    words.observe(el, { subtree: true, childList: true, characterData: true });
    window.addEventListener("beforeprint", fit);
    return () => {
      words.disconnect();
      window.removeEventListener("beforeprint", fit);
    };
  }, []);
  return <div ref={box} className={className} style={{ "--fit": start } as CSSProperties}>{children}</div>;
}
