"use client";

import type { ReadResult } from "../../retail/contracts";
import { useLanguage } from "./i18n";
import { useDisplay } from "./live-controls";
import { Empty, Tag } from "./view";

const labels = {
  draft: "Draft", requested: "Claim requested", confirmed: "Supplier confirmed", returned: "Goods returned",
  "replacement-received": "Replacement received", "refund-recorded": "Refund recorded", "credit-recorded": "Supplier credit recorded", refused: "Claim refused",
} as const;

export function SupplierClaims({ order }: { order: ReadResult<"order"> }) {
  const { t } = useLanguage();
  const { money, date, quantity } = useDisplay();
  return <details className="rp-panel rp-progressive">
    <summary>{t("Supplier returns and claims")}</summary>
    {order.claims?.length ? <ul className="rp-claims-list rp-stack">{order.claims.map((claim) => <li key={claim.id} className="rp-item rp-stack">
      <div><Tag>{t(labels[claim.status])}</Tag><p><strong translate="no">{claim.productName}</strong> · {quantity(claim.quantity)} {claim.unit}</p>
        <p>{claim.reason}</p></div>
      <dl className="rp-definition">
        <div><dt>{t("Reference")}</dt><dd translate="no">{claim.id}</dd></div>
        {claim.batchCode && <div><dt>{t("Batch code")}</dt><dd translate="no">{claim.batchCode}</dd></div>}
        {claim.requestBy && <div><dt>{t("Claim deadline")}</dt><dd>{date(claim.requestBy)}</dd></div>}
        {claim.terms && <div><dt>{t("Supplier return terms")}</dt><dd>{claim.terms}</dd></div>}
        {claim.evidence && <div><dt>{t("Evidence")}</dt><dd>{claim.evidence}</dd></div>}
        {claim.returnedQuantity !== undefined && <div><dt>{t("Actual returned quantity")}</dt><dd>{quantity(claim.returnedQuantity)} {claim.unit}</dd></div>}
        {claim.replacementQuantity !== undefined && <div><dt>{t("Replacement received")}</dt><dd>{quantity(claim.replacementQuantity)} {claim.unit}</dd></div>}
        {claim.actualRefund !== undefined && <div><dt>{t("Actual refund")}</dt><dd>{money(claim.actualRefund)}</dd></div>}
        {claim.actualCredit !== undefined && <div><dt>{t("Actual supplier credit")}</dt><dd>{money(claim.actualCredit)}</dd></div>}
      </dl>
    </li>)}</ul> : <Empty title={t(order.claims ? "No supplier claims recorded" : "Supplier claim history unavailable")}
      description={t("An inquiry draft does not create a supplier claim or a financial entry.")} />}
  </details>;
}
