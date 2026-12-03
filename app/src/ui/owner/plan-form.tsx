"use client";

import Link from "next/link";
import { Icon } from "../icons";
import { Stepper } from "../stepper";
import { ProductPhoto } from "../product-photo";
import { Text, useLanguage } from "../language";
import { explain, translate } from "../locale";
import { decision, rm } from "./format";
import type { Plan, PlanItem, Result } from "./types";
import { useSaves } from "./use-saves";

/** "+8 vs last week": the count, not a percent, so it never disagrees with the reason's own percent (r3 nit 6). */
const change = (from: number, to: number) => `${to >= from ? "+" : "−"}${Math.abs(to - from)}`;

/** "You changed 45 → 40 · Tomorrow: 40 Egg tarts · ingredients −RM 5.51" (interaction-design §5). */
/**
 * Tomorrow's Bake Plan for the Owner (pic/05 screen 1): the biggest change the planner made on top
 * with its reasons; every product with last week's number, its "why", and a stepper. A change is
 * saved at once and shows what it does.
 */
export function PlanForm({ plan, setPlanned }: { plan: Plan; setPlanned: (product: string, planned: number) => Promise<Result<Plan>> }) {
  const { value, setValue, error, saving, save } = useSaves(plan);
  const locale = useLanguage();
  const t = (key: string, params?: Record<string, number | string>) => translate(locale, key, params);
  function consequence(item: PlanItem) {
    const diff = item.planned - item.suggested;
    const cost = item.costPerUnit === null ? "" : ` · ${t("cost basis {amount}", { amount: (diff > 0 ? "+" : "−") + rm(Math.abs(diff) * item.costPerUnit) })}`;
    return t("You changed {from} → {to} · Expected demand: {to} selling packs", { from: item.suggested, to: item.planned }) + cost;
  }
  const biggest = [...value.items]
    .filter((i) => i.lastWeek !== null && i.lastWeek !== i.suggested)
    .sort((a, b) => Math.abs(b.suggested - b.lastWeek!) / Math.max(1, b.lastWeek!) - Math.abs(a.suggested - a.lastWeek!) / Math.max(1, a.lastWeek!))[0];

  function set(product: string, planned: number) {
    setValue((p) => ({ ...p, items: p.items.map((i) => (i.product === product ? { ...i, planned } : i)) }));
    save(() => setPlanned(product, planned));
  }

  return (
    <>
      {biggest && (
        <section className="card black" aria-label={`Biggest change: ${biggest.product}`}>
          <div className="card-head">
            <h2 className="heading with-icon">
              <span aria-hidden="true"><ProductPhoto name={biggest.product} /></span>
              {biggest.product} {biggest.lastWeek} → {biggest.suggested}
            </h2>
            <span className="chip num">{t("{change} vs last week", { change: change(biggest.lastWeek!, biggest.suggested) })}</span>
          </div>
          <p className="on-black-muted" style={{ marginTop: 6 }}>
            {explain(locale, biggest.reason)}
          </p>
        </section>
      )}

      <ul className="card list" aria-label="Tomorrow's products">
        {value.items.map((item) => {
          const edited = item.planned !== item.suggested;
          return (
            <li key={item.product} className="row-item">
              <div className="row-main">
                <span className="thumb sm" aria-hidden="true">
                  <ProductPhoto name={item.product} />
                </span>
                <span className="row-name">{item.product}</span>
                {item.lastWeek !== null && item.lastWeek !== item.planned && (
                  <s className="strike num" aria-label={`last week ${item.lastWeek}`}>
                    {item.lastWeek}
                  </s>
                )}
                <Stepper label={item.product} value={item.planned} changed={edited} onChange={(v) => set(item.product, v)} />
              </div>
              <p className={edited ? "caption ink" : "caption"} style={edited ? { fontWeight: 700 } : undefined}>
                {edited ? consequence(item) : explain(locale, decision(item.reason))}
              </p>
            </li>
          );
        })}
      </ul>
      <p className="caption"><Text>Crossed out: selling packs sold on the same day last week. A change here is for tomorrow only.</Text></p>

      <div className="footer">
        {error && (
          <p className="caption red-ink" role="alert" style={{ textAlign: "center" }}>
            {explain(locale, error)}
          </p>
        )}
        <Link href="/owner/buy" className="btn primary" aria-disabled={saving} onClick={(e) => saving && e.preventDefault()}>
          <Text>{saving ? "Saving…" : "Next · what to buy"}</Text> <Icon name="right" />
        </Link>
      </div>
    </>
  );
}
