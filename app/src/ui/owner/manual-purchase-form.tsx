"use client";

/**
 * The manual purchase form (user 2026-12-08): the Owner picks a Supplier, searches the Catalog for any stocked
 * item (suggested tonight or not), and types each line by stock unit or by case. Amounts are worked out here
 * for the eye only; the server checks and saves them.
 */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ManualChoices, ManualPurchase } from "../../packages/manual-purchase";
import { Icon } from "../icons";
import { useLanguage } from "../language";
import { translate } from "../locale";
import { PAYMENT_WORDS, TRANSPORT_WORDS } from "./manual-purchase-words";

type SaveResult = { ok: true; id: number } | { ok: false; error: string };
type Row = { ingredientId: number; enteredAs: "unit" | "case"; quantity: string; price: string };


const rm = (value: number) => `RM ${value.toFixed(2)}`;
// Plain decimal numbers only: Number() would also take "1e2" and "0x10" (review N4).
const numberOf = (text: string) => (/^\d+(\.\d+)?$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);
const trim = (value: number) => String(Math.round(value * 1000) / 1000);

export function ManualPurchaseForm({ choices, draft, today, save }: {
  choices: ManualChoices;
  draft: ManualPurchase | null;
  today: string;
  save: (input: unknown, id: number | null) => Promise<SaveResult>;
}) {
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const router = useRouter();
  const [supplierId, setSupplierId] = useState<number | "">(draft?.supplierId ?? "");
  const [rows, setRows] = useState<Row[]>(() => (draft?.lines ?? []).map((l) => ({ ingredientId: l.ingredientId, enteredAs: l.enteredAs, quantity: trim(l.quantity), price: l.price.toFixed(2) })));
  const [expectedOn, setExpectedOn] = useState(draft?.expectedOn ?? "");
  const [transport, setTransport] = useState<string>(draft?.transport ?? "");
  const [payment, setPayment] = useState<string>(draft?.payment ?? "");
  const [note, setNote] = useState(draft?.note ?? "");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"draft" | "review" | null>(null);

  const items = useMemo(() => new Map(choices.items.map((i) => [i.ingredientId, i])), [choices.items]);
  const chosen = new Set(rows.map((r) => r.ingredientId));
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length ? choices.items.filter((i) => words.every((w) => `${i.name} ${i.category ?? ""}`.toLowerCase().includes(w))).slice(0, 8) : [];
  const supplier = choices.suppliers.find((s) => s.id === supplierId);

  /** The latest price on record with this Supplier, for one of what is entered. */
  const priceFor = (ingredientId: number, enteredAs: "unit" | "case") => {
    const unit = supplierId === "" ? undefined : choices.prices[`${supplierId}:${ingredientId}`];
    return unit === undefined ? "" : (enteredAs === "case" ? unit * items.get(ingredientId)!.caseSize : unit).toFixed(2);
  };
  const add = (ingredientId: number) => {
    setRows((now) => [...now, { ingredientId, enteredAs: "unit", quantity: "", price: priceFor(ingredientId, "unit") }]);
    setSearch("");
  };
  const change = (ingredientId: number, patch: Partial<Row>) => setRows((now) => now.map((r) => (r.ingredientId === ingredientId ? { ...r, ...patch } : r)));
  const amountOf = (row: Row) => {
    const amount = numberOf(row.quantity) * numberOf(row.price);
    return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : null;
  };
  const total = rows.reduce((sum, r) => sum + (amountOf(r) ?? 0), 0);

  async function submit(next: "draft" | "review") {
    if (busy) return;
    setError(null);
    if (supplierId === "") return setError("Pick a Supplier");
    if (!rows.length) return setError("Add at least one item");
    setBusy(next);
    const result = await save({
      supplierId, expectedOn, transport, payment, note,
      lines: rows.map((r) => ({ ingredientId: r.ingredientId, enteredAs: r.enteredAs, quantity: numberOf(r.quantity), price: numberOf(r.price) })),
    }, draft?.id ?? null).catch(() => ({ ok: false as const, error: "Could not save that. Check the numbers and try again." }));
    if (!result.ok) {
      setBusy(null);
      return setError(result.error);
    }
    router.push(next === "review" ? `/owner/buy/manual/${result.id}/review` : "/owner/buy");
    router.refresh();
  }

  return (
    <form className="manual-form" onSubmit={(event) => { event.preventDefault(); void submit("review"); }}>
      <section className="card white manual-card">
        <label className="manual-label" htmlFor="manual-supplier">{t("Supplier")}</label>
        <select id="manual-supplier" className="field" value={supplierId} required
          onChange={(event) => {
            const next = event.target.value === "" ? "" : Number(event.target.value);
            // A price that came from the old Supplier's record follows the new Supplier's; one the Owner typed stays (review N3).
            setRows((now) => now.map((r) => {
              const size = r.enteredAs === "case" ? items.get(r.ingredientId)!.caseSize : 1;
              const from = (id: number | "") => { const unit = id === "" ? undefined : choices.prices[`${id}:${r.ingredientId}`]; return unit === undefined ? "" : (unit * size).toFixed(2); };
              return r.price === "" || r.price === from(supplierId) ? { ...r, price: from(next) } : r;
            }));
            setSupplierId(next);
          }}>
          <option value="">{t("Pick a Supplier")}</option>
          {choices.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {supplier && <p className="caption">{t(supplier.telegram ? "Connected on Telegram: you can send this purchase to them from Stockvia." : "Not connected on Telegram: order by phone or WhatsApp, then record the purchase here.")}</p>}
      </section>

      <section className="card white manual-card">
        <label className="manual-label" htmlFor="manual-search">{t("Add items from the Catalog")}</label>
        <div className="manual-search">
          <Icon name="zoom" size={18} />
          <input id="manual-search" className="field" type="search" value={search} placeholder={t("Search by item name")} autoComplete="off"
            onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
        </div>
        <p className="caption">{t("Any item you stock can be added, also one that is not on tonight's suggested list.")}</p>
        {words.length > 0 && (
          <ul className="manual-results">
            {matches.map((i) => (
              <li key={i.ingredientId}>
                <span><b>{i.name}</b><small>{i.caseSize > 1 ? t("{unit} · case of {size}", { unit: i.unit, size: trim(i.caseSize) }) : i.unit}</small></span>
                <button type="button" className="btn sm" disabled={chosen.has(i.ingredientId)} onClick={() => add(i.ingredientId)}>
                  {t(chosen.has(i.ingredientId) ? "Added" : "Add")}
                </button>
              </li>
            ))}
            {!matches.length && <li className="caption">{t("No item matches that name.")}</li>}
          </ul>
        )}

        {rows.length > 0 && (
          <ul className="manual-lines">
            {rows.map((row) => {
              const item = items.get(row.ingredientId);
              if (!item) return null;
              const amount = amountOf(row);
              const quantity = numberOf(row.quantity), price = numberOf(row.price);
              const byCase = row.enteredAs === "case";
              return (
                <li key={row.ingredientId} className="manual-line">
                  <div className="manual-line-head">
                    <b>{item.name}</b>
                    <button type="button" className="manual-remove" aria-label={t("Remove {item}", { item: item.name })} onClick={() => setRows((now) => now.filter((r) => r.ingredientId !== row.ingredientId))}><Icon name="x" size={16} /></button>
                  </div>
                  <div className="manual-line-fields">
                    <label>{t("Quantity")}
                      <input className="field" inputMode="decimal" value={row.quantity} required onChange={(event) => change(row.ingredientId, { quantity: event.target.value })} />
                    </label>
                    <label>{t("Entered by")}
                      <select className="field" value={row.enteredAs} disabled={item.caseSize <= 1}
                        onChange={(event) => { const enteredAs = event.target.value === "case" ? "case" : "unit"; change(row.ingredientId, { enteredAs, price: priceFor(row.ingredientId, enteredAs) || row.price }); }}>
                        <option value="unit">{item.unit}</option>
                        {item.caseSize > 1 && <option value="case">{t("Case of {size} {unit}", { size: trim(item.caseSize), unit: item.unit })}</option>}
                      </select>
                    </label>
                    <label>{t(byCase ? "Price per case (RM)" : "Price per {unit} (RM)", { unit: item.unit })}
                      <input className="field" inputMode="decimal" value={row.price} required onChange={(event) => change(row.ingredientId, { price: event.target.value })} />
                    </label>
                    <p className="manual-amount"><span>{t("Subtotal")}</span><b className="num">{amount === null ? "–" : rm(amount)}</b></p>
                  </div>
                  {byCase && Number.isFinite(quantity) && quantity > 0 && (
                    <p className="caption">{t("= {units} {unit} into stock", { units: trim(quantity * item.caseSize), unit: item.unit })}{Number.isFinite(price) ? ` · ${t("{price} per {unit}", { price: rm(price / item.caseSize), unit: item.unit })}` : ""}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="manual-total"><span>{t("Total")}</span><b className="num">{rm(total)}</b></p>
      </section>

      <section className="card white manual-card">
        <b className="manual-label">{t("Delivery details (optional)")}</b>
        <p className="caption">{t("Leave anything blank and it shows as To be confirmed. You can fill it in later on the purchase order.")}</p>
        <div className="manual-terms">
          <label>{t("Expected arrival")}
            <input className="field" type="date" min={today} value={expectedOn} onChange={(event) => setExpectedOn(event.target.value)} />
          </label>
          <label>{t("Transport")}
            <select className="field" value={transport} onChange={(event) => setTransport(event.target.value)}>
              <option value="">{t("To be confirmed")}</option>
              {Object.entries(TRANSPORT_WORDS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </label>
          <label>{t("Payment method")}
            <select className="field" value={payment} onChange={(event) => setPayment(event.target.value)}>
              <option value="">{t("To be confirmed")}</option>
              {Object.entries(PAYMENT_WORDS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </label>
        </div>
        <p className="caption">{t("The payment method is only what you agreed. It does not mark the order as paid.")}</p>
        <label>{t("Note")}
          <textarea className="field" rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
      </section>

      {error && <p className="merchant-form-error" role="alert">{t(error)}</p>}
      <div className="manual-actions">
        <button type="button" className="btn sm" disabled={busy !== null} aria-busy={busy === "draft"} onClick={() => void submit("draft")}>{t(busy === "draft" ? "Saving…" : "Save draft")}</button>
        <button type="submit" className="btn ready-yes sm" disabled={busy !== null} aria-busy={busy === "review"}>{t(busy === "review" ? "Saving…" : "Review purchase")}</button>
      </div>
    </form>
  );
}
