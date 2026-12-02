"use client";

import { useId, type ComponentProps } from "react";
import type { ReadResult } from "../../retail/contracts";
import { useRead } from "../../retail/live-state";
import type { RecoveryCase } from "../../retail/stock-optimization";
import { useLanguage } from "./i18n";
import { optimizationHref } from "./navigation";
import { Glyph } from "./view";
import { InventoryDecisionLinks } from "./workflow";

type Decisions = ComponentProps<typeof InventoryDecisionLinks>["items"];

type Summary = NonNullable<ReadResult<"stockRecoveryCases">["summary"]>;
type Action = { record: RecoveryCase; problem?: string };

const pendingStatuses = new Set(["review", "insufficient", "awaiting-supplier", "blocked", "failed"]);
const replenishmentIssues = new Set(["Out of stock", "Stockout forecast", "Low stock"]);

function summarize(items: readonly Action[]) {
  const counts: Summary = { pending: 0, urgent: 0, replenishment: 0, opportunities: 0 };
  let firstUrgent: Action | undefined;
  for (const item of items) {
    const { record } = item;
    const recommendation = record.recommendation;
    const unsafe = record.condition === "expired" || record.condition === "unsafe";
    if (recommendation ? !pendingStatuses.has(recommendation.status) : !unsafe || record.available <= 0) continue;
    const problem = record.condition === "expired" ? "Expired" : record.condition === "unsafe" ? "Unsafe" : item.problem ?? recommendation?.issue;
    const replenishment = !unsafe && (recommendation?.nextAction?.kind === "purchase-plan" || replenishmentIssues.has(problem ?? ""));
    const urgent = unsafe || problem === "Out of stock" || problem === "Stockout forecast";
    counts.pending++;
    if (urgent) {
      counts.urgent++;
      firstUrgent ??= { record, problem };
    }
    if (replenishment) counts.replenishment++;
    if (!urgent && !replenishment) counts.opportunities++;
  }
  return { counts, firstUrgent };
}

export function InventoryActionBrief({ items, summary, partial, sample, loading, retry, decisions }: {
  items?: readonly Action[]; summary?: Summary; partial?: boolean; sample?: boolean; loading?: boolean; retry?: () => void; decisions: Decisions;
}) {
  const { t, locale } = useLanguage();
  const heading = useId();
  const number = new Intl.NumberFormat(locale);
  const current = items && summarize(items);
  const counts = summary ?? current?.counts;
  const urgent = counts?.urgent ? current?.firstUrgent : undefined;
  return <section className="rp-inventory-brief" aria-labelledby={heading}>
    <div className="rp-inventory-brief-head">
      <span className="rp-inventory-brief-icon"><Glyph name="sparkle" size={22} /></span>
      <div>
        <h2 id={heading}>{t("Stock actions")}</h2>
        {sample && <p>{t("Sample analytics")}</p>}
      </div>
    </div>
    <div className="rp-inventory-brief-body" aria-live="polite" aria-busy={loading}>
      {counts && (counts.pending > 0 || (partial && !summary)) ? <>
        {partial && !summary && <p className="rp-inventory-brief-scope">{t("Counts from the first page")}</p>}
        <dl>
          {([
            ["Pending items", counts.pending], ["Urgent stock issues", counts.urgent],
            ["Replenishment suggestions", counts.replenishment], ["Other stock opportunities", counts.opportunities],
          ] as const).map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{number.format(value)}</dd></div>)}
        </dl>
        {urgent && <p className="rp-inventory-brief-urgent">
          <Glyph name="alert" size={16} />{t(urgent.problem ?? "Urgent stock issues")} ·{" "}
          <strong translate="no">{urgent.record.productName ?? urgent.record.sku ?? urgent.record.productId}</strong>
        </p>}
      </> : <p>{t(loading ? "Loading stock actions…" : counts ? "No stock actions pending" : "Stock action summary unavailable")}</p>}
    </div>
    <div className="rp-inventory-brief-controls">
      <a className="rp-btn rp-primary" href={optimizationHref()}>{t("Review stock actions")}<Glyph name="arrow" size={16} /></a>
      {retry && <button type="button" className="rp-inventory-brief-retry" onClick={retry}>{t("Retry")}</button>}
    </div>
    <InventoryDecisionLinks items={decisions} />
  </section>;
}

export function LiveInventoryActionBrief({ decisions }: { decisions: Decisions }) {
  const { result, retry } = useRead("stockRecoveryCases", { limit: 12 });
  return <InventoryActionBrief
    decisions={decisions}
    items={result.status === "ready" ? result.data.items.map((record) => ({ record })) : undefined}
    summary={result.status === "ready" ? result.data.summary : undefined}
    partial={result.status === "ready" && (result.data.nextCursor !== null || (result.data.total ?? 0) > result.data.items.length)}
    loading={result.status === "loading"} retry={result.status === "error" ? retry : undefined}
  />;
}
