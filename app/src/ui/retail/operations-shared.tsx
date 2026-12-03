import { useLanguage, useSampleFormat } from "./i18n";
import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import type { Product, Sale } from "../../retail/development/model";
import { roundMoney } from "../../retail/development/retail-types";
import { Empty, Glyph, Modal, Tag } from "./view";
import { ProductIdentity } from "./product-identity";

export function quantityStep(unit: string | undefined) {
  return unit === "kg" || unit === "L" ? 0.001 : 1;
}

export function matchesProduct(product: Product, query: string) {
  const lookup = [product.name, product.sku, product.barcode, product.category, product.brand, product.packaging].join(" ").toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every((term) => lookup.includes(term));
}

export function ProductName({ product, detail = [product.brand, product.packaging].filter(Boolean).join(" · ") }: { product: Product; detail?: string }) {
  return <ProductIdentity name={product.name} src={product.image} detail={detail} />;
}

export function StockTag({ status }: { status: string }) {
  const tone = status === "Out of stock" || status === "Expired" ? "red" : status === "Low stock" || status === "Expiring soon" ? "amber" : status === "Overstock" ? "blue" : "green";
  return <Tag tone={tone}>{status}</Tag>;
}

export function SearchField({ name, value, onChange, placeholder }: {
  name: string; value: string; onChange: (value: string) => void; placeholder: string;
}) {
  return <label className="rp-op-search">
    <Glyph name="search" size={17} />
    <input type="search" name={name} aria-label={placeholder.replace(/…$/, "")} autoComplete="off" placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
  </label>;
}

export function Table({ label, columns, children, className = "" }: { label?: string; columns: string[]; children: ReactNode; className?: string }) {
  const { t } = useLanguage();
  const rows = Children.map(children, (row) => {
    if (!isValidElement<{ children: ReactNode; role?: string }>(row) || row.type !== "tr") return row;
    return cloneElement(row, { role: "row" }, Children.toArray(row.props.children).map((cell, index) => {
      if (!isValidElement<{ children: ReactNode; role?: string }>(cell)) return cell;
      if (index === 0) return cloneElement(cell, { role: "rowheader" });
      return cloneElement(cell, { role: "cell" }, <><span className="rp-mobile-cell-label" aria-hidden="true">{t(columns[index] ?? "")}</span><div>{cell.props.children}</div></>);
    }));
  });
  return <div className={`rp-table-wrap rp-adaptive-table ${className}`}><table role="table" aria-label={label && t(label)}>
    <thead role="rowgroup"><tr role="row">{columns.map((column) => <th key={column} role="columnheader" scope="col">{t(column)}</th>)}</tr></thead>
    <tbody role="rowgroup">{rows}</tbody>
  </table></div>;
}

export function Pager({ name, total, page, pageSize, setPage }: {
  name: string; total: number; page: number; pageSize: number; setPage: (page: number) => void;
}) {
  const { t } = useLanguage();
  if (total === 0) return null;
  return <footer className="rp-op-pager">
    <span>{t("{0}–{1} of {2} {3}", [page * pageSize + 1, Math.min(total, (page + 1) * pageSize), total, t(name)])}</span>
    {total > pageSize && <div className="rp-actions">
      <button className="rp-btn rp-outline" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>{t("Previous")}</button>
      <button className="rp-btn rp-outline" type="button" disabled={(page + 1) * pageSize >= total} onClick={() => setPage(page + 1)}>{t("Next")}</button>
    </div>}
  </footer>;
}

export function Receipt({ sale, products, onClose }: { sale: Sale; products: Product[]; onClose: () => void }) {
  const { money, displayQty, displayDate } = useSampleFormat();
  const { t } = useLanguage();
  return <Modal title={t("Sale receipt")} description={`${sale.id} · ${displayDate(sale.date)} · ${sale.channel}`} onClose={onClose}>
    {sale.lines.length > 0 ? <Table label={t("Receipt items")} columns={["Item", "Quantity", "Unit price", "Amount"]}>
      {sale.lines.map((line, index) => <tr key={`${line.productId}-${index}`}>
        <td>{products.find((product) => product.id === line.productId)?.name ?? line.productId}</td>
        <td className="rp-op-number">{displayQty(line.quantity)}</td>
        <td className="rp-op-number">{money(line.unitPrice)}</td>
        <td className="rp-op-number">{money(roundMoney(line.quantity * line.unitPrice))}</td>
      </tr>)}
    </Table> : <Empty title={t("No items on this receipt")} />}
    <dl className="rp-op-totals">
      <div><dt>{t("Subtotal")}</dt><dd>{money(sale.total + sale.discount)}</dd></div>
      <div><dt>{t("Discount")}</dt><dd>{money(sale.discount)}</dd></div>
      <div className="rp-op-total"><dt>{t("Total")}</dt><dd>{money(sale.total)}</dd></div>
    </dl>
    <div className="rp-actions rp-op-form-actions"><button className="rp-btn rp-primary" type="button" onClick={onClose}>{t("Done")}</button></div>
  </Modal>;
}
