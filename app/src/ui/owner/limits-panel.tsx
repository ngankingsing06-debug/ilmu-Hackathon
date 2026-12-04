"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { useLanguage } from "../language";
import { explain, translate } from "../locale";
import { rm } from "./format";
import type { Limits, Result } from "./types";

/**
 * Your limits (review 2026-12-04 r1, item 4), reachable from Quotes before any negotiation: the most per
 * unit for every item (none: the assistant never negotiates it), the most for one order, and which
 * Suppliers it may negotiate with. Each error stays next to the value it is about.
 */
export function LimitsPanel({
  limits,
  setItemLimit,
  setOrderLimit,
  setMayNegotiate,
}: {
  limits: Limits;
  setItemLimit: (ingredientId: number, max: number | null) => Promise<Result<void>>;
  setOrderLimit: (max: number | null) => Promise<Result<void>>;
  setMayNegotiate: (supplierId: number, may: boolean) => Promise<Result<void>>;
}) {
  const locale = useLanguage();
  const router = useRouter();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suppliers, setSuppliers] = useState(limits.suppliers);
  useEffect(() => setSuppliers(limits.suppliers), [limits.suppliers]);

  const valueOf = (key: string, current: number | null) => values[key] ?? (current === null ? "" : String(current));
  const parse = (raw: string) => (raw.trim() === "" ? null : Number(raw.replace(",", ".")));

  async function save(key: string, work: () => Promise<Result<void>>) {
    setBusy(true);
    setSaved(null);
    const r = await work().catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
    setBusy(false);
    setErrors((e) => {
      const { [key]: _, ...rest } = e;
      return r.ok ? rest : { ...rest, [key]: r.error };
    });
    if (r.ok) {
      setSaved(key);
      router.refresh();
    }
  }

  return (
    <div className="manage-stack">
      <section className="card" aria-label={t("Most for any one order")}>
        <h2 className="heading">{t("Most for any one order")}</h2>
        <form className="limits-row" onSubmit={(e) => {
          e.preventDefault();
          const v = parse(valueOf("order", limits.maxOrderTotal));
          if (v !== null && Number.isNaN(v)) return setErrors((x) => ({ ...x, order: "Enter the limit as an amount in RM" }));
          void save("order", () => setOrderLimit(v));
        }}>
          <label className="visually-hidden" htmlFor="limit-order">{t("Most for any one order (RM)")}</label>
          <input id="limit-order" className="field" inputMode="decimal" value={valueOf("order", limits.maxOrderTotal)} onChange={(e) => setValues((x) => ({ ...x, order: e.target.value }))} placeholder={t("no limit")} />
          <button type="submit" className="btn sm quotes-outline" disabled={busy}>{t("Save")}</button>
          {saved === "order" && <span className="caption">{t("Saved")}</span>}
          {errors.order && <span className="field-error" role="alert">{explain(locale, errors.order)}</span>}
        </form>
        <p className="caption">{t("An order over this limit is never agreed by the assistant: it stops and asks you.")}</p>
      </section>

      <section className="card" aria-label={t("Most you pay each")}>
        <h2 className="heading">{t("Most you pay each")}</h2>
        <p className="caption">{t("An item without a limit is never negotiated. Tonight's items come first.")}</p>
        <ul className="limits-table">
          {limits.items.map((i) => {
            const key = `item:${i.ingredientId}`;
            return (
              <li key={i.ingredientId}>
                <span>
                  <b>{i.item}</b>
                  <span className="caption" style={{ display: "block" }}>
                    {i.tonight ? t("in tonight's orders") : t("not in tonight's orders")}
                    {i.sellingPrice !== null && ` · ${t("you sell at {price}", { price: rm(i.sellingPrice) })}`}
                  </span>
                </span>
                {i.contract ? (
                  <span className="caption">{t("contract: never negotiated")}</span>
                ) : (
                  <form className="limits-row" onSubmit={(e) => {
                    e.preventDefault();
                    const v = parse(valueOf(key, i.maxUnitPrice));
                    if (v !== null && Number.isNaN(v)) return setErrors((x) => ({ ...x, [key]: "Enter the limit as an amount in RM" }));
                    void save(key, () => setItemLimit(i.ingredientId, v));
                  }}>
                    <label className="visually-hidden" htmlFor={key}>{t("Most you pay each for {item} (RM)", { item: i.item })}</label>
                    <input id={key} className="field" inputMode="decimal" value={valueOf(key, i.maxUnitPrice)} onChange={(e) => setValues((x) => ({ ...x, [key]: e.target.value }))} placeholder={t("no limit")} />
                    <button type="submit" className="btn sm quotes-outline" disabled={busy}>{t("Save")}</button>
                  </form>
                )}
                <span>
                  {saved === key && <span className="caption">{t("Saved")}</span>}
                  {errors[key] && <span className="field-error" role="alert">{explain(locale, errors[key]!)}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card" aria-label={t("Suppliers the assistant may negotiate with")}>
        <h2 className="heading">{t("Suppliers the assistant may negotiate with")}</h2>
        <ul className="limit-suppliers">
          {suppliers.map((s) => (
            <li key={s.id}>
              <span>{s.name} {s.sample && <span className="tag sample">{t("SAMPLE")}</span>}</span>
              {s.contract ? (
                <span className="caption">{t("contract: never negotiated")}</span>
              ) : (
                <input type="checkbox" role="switch" className="switch" checked={s.mayNegotiate} disabled={busy} aria-label={t("Negotiate with {supplier}", { supplier: s.name })}
                  onChange={(e) => {
                    const may = e.target.checked;
                    setSuppliers((list) => list.map((x) => (x.id === s.id ? { ...x, mayNegotiate: may } : x)));
                    void save(`supplier:${s.id}`, () => setMayNegotiate(s.id, may));
                  }} />
              )}
            </li>
          ))}
        </ul>
        {Object.entries(errors).filter(([k]) => k.startsWith("supplier:")).map(([k, e]) => <p key={k} className="field-error" role="alert">{explain(locale, e)}</p>)}
        <p className="caption">{t("At most one counter-offer per quote. An item without a limit is never negotiated. Over a limit, or an order over {max}: it stops and asks you.", { max: limits.maxOrderTotal === null ? t("your limit") : rm(limits.maxOrderTotal) })}</p>
      </section>
      <Link href="/owner/quotes" className="btn primary quotes-act">{t("Back to quotes")} <Icon name="right" /></Link>
    </div>
  );
}
