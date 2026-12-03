"use client";

import { useMemo, useState } from "react";
import { compareQuotes, replenishment } from "../../retail/development/analytics";
import { createOrder, setOrderStatus, type DemoState } from "../../retail/development/model";
import { hasOpenProductOrder } from "../../retail/development/stock-actions";
import { useLanguage, useSampleFormat } from "./i18n";
import { Table } from "./operations-shared";
import { ProductIdentity } from "./product-identity";
import { purchasingHref } from "./procurement";
import { Empty, Panel, Tag, type ScreenProps } from "./view";

export function PreparedPurchase({ state, commit, go, focusId }: Pick<ScreenProps, "state" | "commit" | "go"> & { focusId?: string }) {
  const { t } = useLanguage();
  const { money, orderDate } = useSampleFormat();
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<string[]>([]);
  const suggestions = useMemo(() => replenishment(state, t).filter((line) =>
    (!focusId || line.product.id === focusId) && !hasOpenProductOrder(state, line.product.id)), [state, t, focusId]);
  const prepared = useMemo(() => suggestions.map((line) => {
    const raw = Number(changes[line.product.id] ?? line.quantity);
    const requested = Number.isFinite(raw) && raw >= .001 && raw <= 1_000_000 && Math.abs(raw * 1000 - Math.round(raw * 1000)) < 1e-6 ? raw : NaN;
    return { line, requested, offer: compareQuotes(state, line.product.id, requested)[0] };
  }), [suggestions, changes, state]);
  const included = prepared.filter(({ line }) => !excluded.includes(line.product.id));
  const complete = included.length > 0 && included.every((item) => !!item.offer);
  const total = included.reduce((value, item) => value + (item.offer?.total ?? 0), 0);

  if (focusId && !prepared.length) return <Panel title={t("Recommended purchase plans")}>
    <Empty title={t("No prepared purchase for this SKU")} description={t("Review incoming orders and current demand before committing to more stock.")} />
    <a className="rp-inline-link" href={purchasingHref("planning", focusId)}>{t("Review stock and open orders")}</a>
  </Panel>;

  function approve() {
    if (!complete) return;
    const saved = commit((current) => {
      const groups = new Map<string, typeof prepared>();
      for (const item of included) {
        if (hasOpenProductOrder(current, item.line.product.id)) throw new Error("A draft already contains this SKU. Review the existing purchase order first.");
        const fresh = compareQuotes(current, item.line.product.id, item.requested)[0];
        if (!fresh || !item.offer || fresh.quote.id !== item.offer.quote.id || fresh.quantity !== item.offer.quantity || fresh.total !== item.offer.total || fresh.arrivesOn !== item.offer.arrivesOn ||
          fresh.deliveryFee !== item.offer.deliveryFee || fresh.discount !== item.offer.discount || fresh.quote.unitCost !== item.offer.quote.unitCost) throw new Error("Updated terms unavailable");
        groups.set(fresh.supplier.id, [...(groups.get(fresh.supplier.id) ?? []), { ...item, offer: fresh }]);
      }
      let updated = current;
      for (const [supplierId, items] of groups) {
        updated = createOrder(updated, {
          supplierId, lines: items.map(({ line, offer }) => ({ productId: line.product.id, quantity: offer!.quantity, unitCost: offer!.quote.unitCost })),
          expectedOn: items.map(({ offer }) => offer!.arrivesOn).sort().at(-1)!,
          deliveryFee: items.reduce((sum, item) => sum + item.offer!.deliveryFee, 0),
          discount: items.reduce((sum, item) => sum + item.offer!.discount, 0),
          note: "Approved sample plan. Delivery and discounts use recorded terms per item.",
        });
        const id = updated.orders[0]!.id;
        updated = setOrderStatus(setOrderStatus(updated, id, "Pending Confirmation"), id, "Confirmed");
      }
      return updated;
    }, "Approval recorded.");
    if (saved) go("orders");
  }

  return <Panel title={t("Recommended purchase plans")} className="rp-prepared-plan" action={<Tag tone="blue">{t("Sample analytics")}</Tag>}>
    {prepared.length ? <div className="rp-stack">
      <p>{t("Orders are grouped by supplier. Delivery fees use each recorded offer.")}</p>
      <Table label="Plan lines" className="rp-plan-lines rp-plan-lines-sample" columns={["Product", "Requested quantity", "Supplier", "Expected", "Landed total"]}>
        {prepared.map(({ line, offer, requested }) => <tr key={line.product.id}>
          <td><ProductIdentity name={line.product.name} src={line.product.image} detail={[line.product.brand, line.product.packaging, line.product.sku].filter(Boolean).join(" · ")} /></td>
          <td><label className="rp-field"><span className="rp-sr-only">{t("Requested quantity")} · {line.product.name} · {line.product.sku}</span><input name={`quantity-${line.product.id}`} type="number" inputMode="decimal" min=".001" max="1000000" step=".001" value={changes[line.product.id] ?? line.quantity} onChange={(event) => setChanges((current) => ({ ...current, [line.product.id]: event.target.value }))} /></label>
          {offer && offer.quantity !== requested && <small>{t("Pack-adjusted quantity {0}", [offer.quantity])}</small>}</td>
          <td>{offer?.supplier.name ?? t(Number.isNaN(requested) ? "Enter valid quantities" : "Awaiting quote")}</td><td>{offer ? orderDate(offer.arrivesOn) : "—"}{offer && !offer.onTime && <p><Tag tone="amber">{t("Review delivery risk")}</Tag></p>}</td><td>{offer ? money(offer.total) : "—"}</td>
        </tr>)}
      </Table>
      <p className="rp-plan-total" role="status"><strong>{t("Landed total")} · {complete ? money(total) : "—"}</strong></p>
      <div className="rp-plan-approval"><button type="button" className="rp-btn rp-primary" disabled={!complete} onClick={approve}>{t("Approve sample plan")}</button></div>
      <details className="rp-progressive"><summary>{t("Recommendation details")}</summary><ul>{prepared.map(({ line, offer }) => <li key={line.product.id}>
        <label className="rp-check"><input type="checkbox" checked={!excluded.includes(line.product.id)} onChange={(event) => setExcluded(event.target.checked ? excluded.filter((id) => id !== line.product.id) : [...excluded, line.product.id])} /> {t("Include in purchase plan")} · {line.product.name}</label>
        <p>{line.reason}{offer && ` · ${t("Unit cost")} ${money(offer.quote.unitCost)} · ${t("Delivery")} ${money(offer.deliveryFee)} · ${t("Discount")} ${money(offer.discount)}`}</p>
      </li>)}</ul></details>
    </div> : <Empty title={t("No replenishment suggestions")} />}
  </Panel>;
}
