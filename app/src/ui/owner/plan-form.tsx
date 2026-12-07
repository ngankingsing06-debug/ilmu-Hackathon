"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Icon } from "../icons";
import { Stepper } from "../stepper";
import { ProductPhoto } from "../product-photo";
import { Text, useLanguage } from "../language";
import { explain, translate } from "../locale";
import { decision, rm } from "./format";
import type { Plan, PlanItem, Result } from "./types";
import { useSaves } from "./use-saves";

function recommendation(reason: string) {
  if (reason.startsWith("Sold out early")) return "Raised after early sell-outs";
  if (reason.includes("plan lowered")) return "Demand below typical";
  if (reason.includes("plan not raised")) return "Limited sell-out evidence";
  if (reason.startsWith("Festive factor")) return "Holiday adjustment";
  return "Forecast details";
}

export function PlanForm({ plan, focus, setPlanned }: { plan: Plan; focus?: string; setPlanned: (product: string, planned: number) => Promise<Result<Plan>> }) {
  const { value, setValue, error, saving, save } = useSaves(plan);
  const highlighted = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!highlighted.current) return;
    const frame = requestAnimationFrame(() => highlighted.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [focus]);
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
      <ul className="card plan-list" aria-label={t("Tomorrow’s products")}>
        {value.items.map((item) => {
          const edited = item.planned !== item.suggested;
          const delta = item.lastWeek === null ? null : item.suggested - item.lastWeek;
          const reason = recommendation(decision(item.reason));
          return (
            <li key={item.product} className="plan-card" ref={item.product === focus ? highlighted : undefined} data-ilmu-focus={item.product === focus || undefined}>
              <div className="plan-product">
                <span className="plan-photo" aria-hidden="true"><ProductPhoto name={item.product} /></span>
                <div>
                  {item.brand && item.product.startsWith(item.brand + " ") ? (
                    <h2 className="heading plan-name"><span className="caption plan-brand">{item.brand}</span>{item.product.slice(item.brand.length + 1)}</h2>
                  ) : <h2 className="heading">{item.product}</h2>}
                  {item.product === biggest?.product && <span className="plan-highlight">{t("Largest change")}</span>}
                </div>
              </div>
              <dl className="plan-baseline">
                <div><dt>{t("Last week")}</dt><dd className="num">{item.lastWeek ?? "—"}</dd></div>
                <div><dt>{t("Suggested")}</dt><dd className="num">{item.suggested}</dd></div>
                {delta !== null && <div className="plan-delta" data-trend={delta > 0 ? "up" : delta < 0 ? "down" : "flat"}>
                  <dt>{t("Change")}</dt><dd className="num" aria-label={t(delta === 0 ? "Unchanged" : delta > 0 ? "Increase of {count}" : "Decrease of {count}", { count: Math.abs(delta) })}>
                    {delta === 0 ? "0" : delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`}
                  </dd>
                </div>}
              </dl>
              <div className="plan-edit">
                <span className="caption">{t("Planned packs")}</span>
                <Stepper label={item.product} value={item.planned} changed={edited} onChange={(v) => set(item.product, v)} />
              </div>
              <details className="plan-reason">
                <summary>{t(reason)}</summary>
                <p className="caption">{explain(locale, item.reason)}</p>
              </details>
              {edited && <p className="caption plan-change" role="status">{consequence(item)}</p>}
            </li>
          );
        })}
      </ul>

      <div className="footer">
        {error && (
          <p className="caption red-ink" role="alert" style={{ textAlign: "center" }}>
            {explain(locale, error)}
          </p>
        )}
        <Link href="/owner/buy" data-ilmu="restock.next" className="btn primary" aria-disabled={saving} onClick={(e) => saving && e.preventDefault()}>
          <Text>{saving ? "Saving…" : "Next · what to buy"}</Text> <Icon name="right" />
        </Link>
      </div>
    </>
  );
}
