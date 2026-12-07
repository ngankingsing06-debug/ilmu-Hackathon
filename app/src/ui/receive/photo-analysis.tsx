"use client";

import { useState } from "react";
import { Text } from "../language";
import { Icon } from "../icons";
import { PhotoView } from "./sample-photo";
import type { StaffDelivery } from "./types";

type Reading = StaffDelivery["photoReadings"][number];

const TAG = {
  fresh: { cls: "tag plain", icon: "check", text: "Looks fresh" },
  questionable: { cls: "tag check", icon: "excl", text: "Please check" },
  spoiled: { cls: "tag bad", icon: "x", text: "Looks spoiled" },
} as const;

/**
 * What the AI saw, one goods photo at a time (2026-12-08): slide through the photos with the arrows or the
 * dots; each shows its picture and, per product in it, the count, the damaged count, the look and the label read.
 */
export function PhotoAnalysis({ readings }: { readings: Reading[] }) {
  const [at, setAt] = useState(0);
  if (readings.length === 0) return null;
  const i = Math.min(at, readings.length - 1);
  const r = readings[i]!;
  const go = (to: number) => setAt((to + readings.length) % readings.length);

  return (
    <section className="card photo-analysis" aria-label="What each photo shows">
      <div className="card-head">
        <h2 className="heading with-icon"><Icon name="scan" size={18} /><Text>{"AI analysis"}</Text></h2>
        <span className="chip"><Text values={{ at: i + 1, count: readings.length }}>{"Photo {at} of {count}"}</Text></span>
      </div>
      <div className="analysis-slide">
        {readings.length > 1 && (
          <button type="button" className="slide-arrow" onClick={() => go(i - 1)} aria-label="Previous photo"><Icon name="back" size={18} /></button>
        )}
        <div className="analysis-shot"><PhotoView photoRef={r.ref} /></div>
        {readings.length > 1 && (
          <button type="button" className="slide-arrow" onClick={() => go(i + 1)} aria-label="Next photo"><Icon name="right" size={18} /></button>
        )}
      </div>
      {readings.length > 1 && (
        <div className="slide-dots" role="tablist" aria-label="Photos">
          {readings.map((x, n) => (
            <button key={x.ref} type="button" role="tab" aria-selected={n === i} aria-label={`Photo ${n + 1}`} className="slide-dot" onClick={() => setAt(n)} />
          ))}
        </div>
      )}
      {!r.read || r.items.length === 0 ? (
        <p className="body-text"><Text>{r.read ? "No product found in this photo." : "No result for this photo. Add it again to check it."}</Text></p>
      ) : (
        <ul className="analysis-items">
          {r.items.map((item, n) => {
            const tag = TAG[item.status];
            return (
              <li key={n}>
                <div className="card-head">
                  <b>{item.name}</b>
                  <span className={tag.cls}><Icon name={tag.icon} size={14} /> <Text>{tag.text}</Text></span>
                </div>
                <p className="analysis-counts">
                  {item.count !== null && <span><Text values={{ count: item.count }}>{"{count} seen"}</Text></span>}
                  {item.defective !== null && item.defective > 0 && <span className="bad"><Text values={{ count: item.defective }}>{"{count} damaged"}</Text></span>}
                  {!item.onDelivery && <span className="off"><Text>{"Not on this delivery"}</Text></span>}
                </p>
                {item.evidence && <p className="caption">{item.evidence}</p>}
                {item.label && <p className="caption"><Text>{"Label read:"}</Text> {item.label}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {r.note && <p className="caption"><Text>{"Not visible:"}</Text> {r.note}</p>}
    </section>
  );
}
