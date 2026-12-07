"use client";

import { Icon } from "../icons";
import { useLanguage } from "../language";
import { localeTags, translate } from "../locale";

/** One "customers who buy `from` also buy `to`" line, as the Reports page shows it. */
export type PairLine = {
  from: string; to: string; both: number; withFrom: number; confidence: number; baseRate: number;
  recentBoth: number; lift: number; status: "stable" | "new" | "watch";
};

const STATUS = { stable: "Stable", new: "New", watch: "Watch" } as const;

function csvCell(cell: string | number) {
  let value = String(cell);
  if (typeof cell === "string" && /^[\s\u0000-\u001F]*[=+@-]/.test(cell)) value = "'" + value;
  return '"' + value.replaceAll('"', '""') + '"';
}

/**
 * Pairs bought together as one row per pair (pic/pairs/01, the user's design, 2026-12-07): the two items as chips,
 * the share as a bar, how often the right item sells anyway, the last 4 weeks, the lift and a status pill.
 * A pair is mined in both directions; the row keeps the one ranked higher (the left item is its "first"). The CSV
 * keeps both directions with every number.
 */
export function PairTable({ name, lines, empty }: { name: string; lines: PairLine[]; empty: string }) {
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const numbers = new Intl.NumberFormat(localeTags[locale], { maximumFractionDigits: 1 });
  const pct = (x: number) => `${x >= 0.095 || x === 0 ? Math.round(x * 100) : numbers.format(Math.round(x * 1000) / 10)}%`;
  const seen = new Set<string>();
  const rows = lines.filter((l) => {
    const key = [l.from, l.to].sort().join("\u0000");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  function download() {
    const head = ["Customers who buy", "Also buy", "Receipts with both", "Receipts with the first", "Share", "Across the shop", "Both, last 4 weeks", "Lift", "Status"].map((h) => t(h));
    const body = lines.map((l) => [l.from, l.to, l.both, l.withFrom, pct(l.confidence), pct(l.baseRate), l.recentBoth, `${numbers.format(l.lift)}×`, t(STATUS[l.status])]);
    const csv = [head, ...body].map((r) => r.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `stockvia-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="card white pair-block" data-report={name}>
      <div className="pair-head">
        <h3 className="pair-title">{t(name)}</h3>
        {lines.length > 0 && (
          <button type="button" className="pair-export" onClick={download} aria-label={`${t("Export CSV")} · ${t(name)}`} title={t("Export CSV")}>
            <Icon name="download" size={20} />
          </button>
        )}
      </div>
      {rows.length === 0 ? <p className="caption pair-empty">{t(empty)}</p> : (
        <div className="report-scroll" tabIndex={0} role="region" aria-label={t(name)}>
          <table className="pair-table">
            <thead>
              <tr>
                <th scope="col">{t("Pair")}</th>
                <th scope="col">{t("Share")}</th>
                <th scope="col" data-numeric>{t("Across the shop")}</th>
                <th scope="col" data-numeric>{t("Last 4 weeks")}</th>
                <th scope="col" data-numeric>{t("Lift")}</th>
                <th scope="col">{t("Status")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={`${l.from}\u0000${l.to}`}>
                  <td className="pair-cell">
                    <span className="pair-items">
                      <span className="pair-chip"><Icon name="cube" size={18} stroke={1.8} /><span>{l.from}</span></span>
                      <span className="pair-arrow" aria-label={t("and")}>↔</span>
                      <span className="pair-chip"><Icon name="cube" size={18} stroke={1.8} /><span>{l.to}</span></span>
                    </span>
                  </td>
                  <td data-label={t("Share")} title={t("{both} of {with} receipts with {from} also have {to}", { both: l.both, with: l.withFrom, from: l.from, to: l.to })}>
                    <span className="pair-share">
                      <span className="pair-bar" aria-hidden="true"><span style={{ width: `${Math.max(2, Math.round(l.confidence * 100))}%` }} /></span>
                      <b>{pct(l.confidence)}</b>
                    </span>
                  </td>
                  <td data-numeric data-label={t("Across the shop")}>{pct(l.baseRate)}</td>
                  <td data-numeric data-label={t("Last 4 weeks")}><span className="pair-num">{l.recentBoth}</span></td>
                  <td data-numeric data-label={t("Lift")}><span className="pair-lift">{numbers.format(l.lift)}×</span></td>
                  <td className="pair-status-cell"><span className={`pair-status ${l.status}`}>{t(STATUS[l.status])}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
