"use client";

import { Text } from "./language";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "./page-header";
import { Icon } from "./icons";
import { Stepper } from "./stepper";
import { ProductPhoto } from "./product-photo";
import { UndoBar } from "./undo-bar";
import { useUndoable, type CommitResult } from "./use-undoable";

type Item = { product: string; planned: number };
type Changes = Record<string, { actual: number; reason: string }>;

const summaryOf = (n: number) => (n === 0 ? "as planned" : `${n} change${n > 1 ? "s" : ""}`);

/**
 * Today's Bake Plan for Staff (pic/01 screen 3). Everything starts at the plan; only changed rows
 * need a reason. Done freezes the changes and shows a 6 s Undo; leaving the screen saves at once.
 */
export function BakePlanForm({
  items,
  reasons,
  confirm,
  header,
}: {
  items: Item[];
  reasons: readonly string[];
  confirm: (changes: Changes) => Promise<CommitResult>;
  /** Page header text; the form adds the "N changes" chip at its right. */
  header: { title: string; subtitle: string; back: string };
}) {
  const [counts, setCounts] = useState<Record<string, number>>(() => Object.fromEntries(items.map((i) => [i.product, i.planned])));
  const [why, setWhy] = useState<Record<string, string>>({});
  const router = useRouter();
  const { pending, saving, error, start, undo } = useUndoable(confirm, {
    beacon: (changes) => ({ kind: "bakePlan", changes }),
    onBeaconSettled: () => router.refresh(),
  });
  const locked = pending !== null;

  const changed = items.filter((i) => counts[i.product] !== i.planned);
  const missing = changed.filter((i) => !why[i.product]);
  const summary = summaryOf(changed.length);

  function done() {
    start(Object.fromEntries(changed.map((i) => [i.product, { actual: counts[i.product]!, reason: why[i.product]! }])));
  }

  return (
    <>
      <PageHeader {...header} right={changed.length > 0 ? <span className="chip solid">{summary}</span> : null} />
      <div className="page">
        <p className="caption"><Text>{"Enter the number of packs on display. The starting numbers are shelf targets."}</Text></p>
        <ul className="card list" aria-label="Products">
          {items.map((item) => {
            const isChanged = counts[item.product] !== item.planned;
            return (
              <li key={item.product} className="row-item">
                <div className="row-main">
                  <span className="thumb sm" aria-hidden="true"><ProductPhoto name={item.product} /></span>
                  <span className="row-name">{item.product}</span>
                  {isChanged && (
                    <s className="strike num" aria-label={`shelf target ${item.planned}`}>
                      {item.planned}
                    </s>
                  )}
                  <Stepper
                    label={item.product}
                    value={counts[item.product]!}
                    changed={isChanged}
                    disabled={locked}
                    onChange={(v) => setCounts((c) => ({ ...c, [item.product]: v }))}
                  />
                </div>
                {isChanged && (
                  <fieldset className="reasons" disabled={locked}>
                    <legend className="caption">
                      <b style={{ color: "var(--black)" }}><Text>{"Why different?"}</Text></b> · required
                    </legend>
                    <div className="chips">
                      {reasons.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className="chip-select"
                          aria-pressed={why[item.product] === r}
                          onClick={() => setWhy((w) => ({ ...w, [item.product]: r }))}
                        >
                          <Text>{r}</Text>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
              </li>
            );
          })}
        </ul>

        <div className="footer">
          {error && (
            <p className="caption" role="alert" style={{ color: "var(--red-ink)", textAlign: "center" }}>
              {error}
            </p>
          )}
          {pending && <UndoBar text={`Shelf check done · ${summaryOf(Object.keys(pending).length)}`} onUndo={undo} saving={saving} />}
          {!pending && missing.length > 0 && (
            <p className="caption" style={{ textAlign: "center" }}>
              Pick a reason for {missing.map((m) => m.product).join(", ")}
            </p>
          )}
          <button type="button" className="btn primary receiving" disabled={missing.length > 0 || locked} onClick={done}>
            <Icon name="check" stroke={2.4} />
            Done · {summary}
          </button>
        </div>
      </div>
    </>
  );
}
