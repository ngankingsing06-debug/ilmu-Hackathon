"use client";
import { useLanguage } from "./language";
import { translate } from "./locale";
import { ProductLabel } from "./product-photo";

type Cell = string | number | null;
function csvCell(cell: Cell) {
  let value = String(cell ?? "");
  if (typeof cell === "string" && /^[\s\u0000-\u001F]*[=+@-]/.test(cell)) value = "'" + value;
  return '"' + value.replaceAll('"', '""') + '"';
}

export function ReportTable({ name, columns, rows, describedBy, photoColumns, numericColumns, insight = false, detailsLabel, footnote, empty = "No records for this period." }: {
  name: string; columns: string[]; rows: Cell[][]; describedBy?: string; photoColumns?: number[];
  numericColumns?: number[]; insight?: boolean; detailsLabel?: string; footnote?: string; empty?: string;
}) {
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  const headers = columns.map(t);
  const Heading = insight ? "h3" : "h2";
  function download() {
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `stockvia-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const body = rows.length ? (
    <>
      {footnote && <p className="caption report-footnote">{t(footnote)}</p>}
      <p className="caption report-scroll-hint">{t("Scroll the table to see more columns.")}</p>
      <div className="report-scroll" tabIndex={0} role="region" aria-label={t(name)}>
        <table className="table">
          <thead><tr>{headers.map((label, i) => <th scope="col" key={i} data-numeric={numericColumns?.includes(i) || undefined}>{label}</th>)}</tr></thead>
          <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, column) => <td key={column} data-numeric={numericColumns?.includes(column) || undefined}>
            {typeof cell === "string" && photoColumns?.includes(column) ? <ProductLabel name={cell} />
              : typeof cell === "string" && cell.startsWith("RM ") ? <span className="report-currency">{cell}</span>
              : cell ?? "—"}
          </td>)}</tr>)}</tbody>
        </table>
      </div>
    </>
  ) : <p className="caption report-empty">{t(empty)}</p>;
  return (
    <section className="card report-block" data-report={name} aria-describedby={describedBy}>
      <div className="card-head report-head"><Heading className="heading">{t(name)}</Heading>
        {rows.length > 0 && <button type="button" className="btn quiet text-btn report-export" onClick={download} aria-label={`${t("Export CSV")} · ${t(name)}`}>{t("Export CSV")}</button>}
      </div>
      {rows.length && detailsLabel ? (
        <details className="report-disclosure">
          <summary>{t(detailsLabel)}</summary>
          {body}
        </details>
      ) : body}
    </section>
  );
}
