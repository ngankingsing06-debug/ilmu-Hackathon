"use client";

import { useState } from "react";
import { Text, useLanguage } from "../language";
import { translate } from "../locale";
import { ProductLabel } from "../product-photo";

export function BundlePromotion({ a, b, support }: { a: string; b: string; support: string }) {
  const locale = useLanguage();
  const [status, setStatus] = useState<"copied" | "manual" | null>(null);
  const draft = translate(locale, "Shop the pair: {a} and {b}. Ask us which packs are available today.", { a, b });
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      setStatus("copied");
    } catch { setStatus("manual"); }
  }
  return (
    <section className="card black bundle-promotion" aria-labelledby="bundle-draft-title">
      <div>
        <h3 id="bundle-draft-title" className="heading"><Text>Bundle to review</Text></h3>
        <p className="on-black-muted"><Text values={{ support }}>{"Bought together on {support} of receipts"}</Text></p>
      </div>
      <p className="body-text"><ProductLabel name={a} /> <span aria-hidden="true">+</span> <ProductLabel name={b} /></p>
      <details className="bundle-draft" open={status === "manual" || undefined}><summary><Text>Draft preview</Text></summary><p className="body-text">{draft}</p></details>
      <button type="button" className="btn inverse sm" onClick={() => void copy()}><Text>Copy promotion draft</Text></button>
      {status && <p className="on-black-muted" role="status"><Text>{status === "copied" ? "Draft copied." : "Select and copy the draft text above."}</Text></p>}
    </section>
  );
}
