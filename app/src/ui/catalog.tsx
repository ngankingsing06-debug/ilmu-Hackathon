"use client";
import { useEffect, useState, type FormEvent } from "react";
import type { CatalogRow } from "../packages/screens/index";
import { useLanguage } from "./language";
import { translate } from "./locale";
import { catalogPhotoChanged, catalogStorageKey, hasCreditedPhoto, localImagePattern, ProductPhoto } from "./product-photo";
import { productNames } from "./product-name";
import { howSoon, whenLabel } from "./dates";

type Details = { sku: string; barcode: string; image?: string; product?: string };
const empty: Details = { sku: "", barcode: "" };
const inputTypes = ["image/png", "image/jpeg", "image/webp"];
const validLocalRecord = (data: unknown): data is Details =>
  !!data && typeof data === "object" && "sku" in data && typeof data.sku === "string" && "barcode" in data && typeof data.barcode === "string" &&
  (!("image" in data) || (typeof data.image === "string" && localImagePattern.test(data.image)));

export function Catalog({ items }: { items: CatalogRow[] }) {
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  const [details, setDetails] = useState<Record<number, Details>>({});
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [stock, setStock] = useState("");
  const [edit, setEdit] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const categories = [...new Set(items.flatMap((item) => item.category ? [item.category] : []))];
  const labels = productNames(items.map((item) => item.name), Object.fromEntries(items.flatMap((item) => item.brand ? [[item.name, item.brand]] : [])));
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(catalogStorageKey) ?? "{}") as Record<string, unknown>;
      const next = Object.fromEntries(Object.entries(raw).filter(([key, value]) => /^\d+$/.test(key) && validLocalRecord(value))) as Record<number, Details>;
      let upgraded = false;
      for (const { id, name } of items) {
        const record = next[id];
        if (record?.image && !record.product) {
          next[id] = { ...record, product: name };
          upgraded = true;
        }
      }
      setDetails(next);
      if (upgraded) {
        localStorage.setItem(catalogStorageKey, JSON.stringify(next));
        window.dispatchEvent(new Event(catalogPhotoChanged));
      }
    } catch { /* Best effort, including storage disabled by the browser. */ }
  }, [items]);

  async function save(event: FormEvent<HTMLFormElement>, id: number, product: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get("image");
    const sku = String(data.get("sku") ?? "").trim();
    const barcode = String(data.get("barcode") ?? "").trim();
    if (Object.entries(details).some(([key, record]) => Number(key) !== id && (
      (sku && record.sku.toLowerCase() === sku.toLowerCase()) || (barcode && record.barcode === barcode)
    ))) return setError("This code or barcode is already in use.");
    let image = data.has("remove") ? undefined : details[id]?.image;
    setSaving(true);
    setError("");
    try {
      if (file instanceof File && file.size > 0) {
        if (file.size > 400 * 1024 || !inputTypes.includes(file.type)) {
          setError("Choose a PNG, JPEG or WebP photo up to 400 KB.");
          return;
        }
        image = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Invalid image"));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const preview = new window.Image();
        preview.src = image;
        await preview.decode();
      }
      const next = { ...details, [id]: { sku, barcode, product, ...(image ? { image } : {}) } };
      localStorage.setItem(catalogStorageKey, JSON.stringify(next));
      window.dispatchEvent(new Event(catalogPhotoChanged));
      setDetails(next);
      setEdit(null);
    } catch {
      setError("Could not save on this browser.");
    } finally {
      setSaving(false);
    }
  }

  const filtered = items.filter((item) => {
    const local = details[item.id] ?? empty;
    const text = [item.name, item.brand, item.variant, item.packaging, item.category, local.sku, local.barcode].join(" ").toLowerCase();
    return text.includes(search.trim().toLowerCase()) && (!category || item.category === category) &&
      (!stock || (stock === "out" ? item.available <= 0 : stock === "low" ? item.available > 0 && item.available <= item.safety : item.available > item.safety));
  });

  const shown = (item: CatalogRow) => item.available <= 0 ? "out" : item.available <= item.safety ? "low" : null;
  const nextExpiry = (item: CatalogRow) => item.batches.find((b) => b.date)?.date;

  return (
    <>
      <div className="manage-filters catalog-filters">
        <input className="field" type="search" aria-label={t("Search products")} placeholder={t("Search products")} value={search} onChange={(event) => setSearch(event.target.value)} />
        <select className="field" aria-label={t("Category")} value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">{t("All categories")}</option>
          {categories.map((name) => <option key={name}>{name}</option>)}
        </select>
        <select className="field" aria-label={t("Availability")} value={stock} onChange={(event) => setStock(event.target.value)}>
          <option value="">{t("All stock")}</option>
          <option value="stock">{t("In stock")}</option><option value="low">{t("Low stock")}</option><option value="out">{t("Out of stock")}</option>
        </select>
      </div>
      {!filtered.length ? <p className="card">{t("No matching products.")}</p> : (
        <div className="card white catalog-table" role="table" aria-label={t("Stock")}>
          <div className="catalog-row catalog-head" role="row">
            <span role="columnheader">{t("Product")}</span>
            <span role="columnheader" className="num">{t("In stock")}</span>
            <span role="columnheader" className="num catalog-col-pack">{t("Per case")}</span>
            <span role="columnheader" className="catalog-col-expiry">{t("Next expiry")}</span>
            <span role="columnheader"><span className="visually-hidden">{t("Edit")}</span></span>
          </div>
          {filtered.map((item) => {
            const local = details[item.id] ?? empty;
            const status = shown(item);
            const expiry = nextExpiry(item);
            const soon = expiry ? howSoon(expiry) : "later";
            const open = edit === item.id;
            const label = labels.get(item.name)!;
            return (
              <div className={`catalog-entry${open ? " open" : ""}`} id={`product-${item.id}`} key={item.id} role="rowgroup">
                <div className="catalog-row" role="row">
                  <span role="cell" className="catalog-name">
                    <span className="thumb sm" aria-hidden="true"><ProductPhoto name={item.name} upload={local.image} /></span>
                    <span>
                      {label.brand && <span className="catalog-brand">{label.brand}</span>}
                      <b>{label.product}{label.size && <span className="catalog-size"> · {label.size}</span>}</b>
                    </span>
                  </span>
                  <span role="cell" className="num catalog-stock">
                    <b>{item.available}</b>
                    {status && <span className="pill" data-tone={status === "out" ? "red" : "amber"}>{t(status === "out" ? "Out" : "Low")}</span>}
                  </span>
                  <span role="cell" className="num catalog-col-pack">{item.caseSize}</span>
                  <span role="cell" className="catalog-col-expiry" data-soon={soon}>{expiry ? whenLabel(expiry, locale) : ""}</span>
                  <span role="cell" className="catalog-edit">
                    <button type="button" className="btn quiet sm" aria-expanded={open} onClick={() => { setEdit(open ? null : item.id); setError(""); }}>{t(open ? "Close" : "Edit")}</button>
                  </span>
                </div>
                {open && (
                  <div className="catalog-more">
                    <dl className="catalog-facts">
                      <div><dt>{t("In stock")}</dt><dd>{item.available}</dd></div>
                      {item.onHand !== item.available && <div><dt>{t("Incl. expired")}</dt><dd>{item.onHand}</dd></div>}
                      <div><dt>{t("Per case")}</dt><dd>{item.caseSize}</dd></div>
                      {local.barcode && <div><dt>{t("Barcode")}</dt><dd>{local.barcode}</dd></div>}
                    </dl>
                    {item.batches.some((b) => b.date) && (
                      <div className="catalog-batches">
                        <p className="caption">{t("Batches")}</p>
                        <ul className="list">{item.batches.filter((b) => b.date).map(({ date, count }) => <li key={date} data-soon={howSoon(date)}>{whenLabel(date, locale)} · {count}</li>)}</ul>
                      </div>
                    )}
                    <form className="catalog-form" onSubmit={(event) => void save(event, item.id, item.name)}>
                      <label>{t("Code")}<input name="sku" className="field" defaultValue={local.sku} maxLength={40} /></label>
                      <label>{t("Barcode")}<input name="barcode" className="field" inputMode="numeric" pattern="[0-9]{1,32}" defaultValue={local.barcode} maxLength={32} /></label>
                      <label>{t("Photo")}<input name="image" type="file" accept={inputTypes.join(",")} /></label>
                      {local.image && <label><input name="remove" type="checkbox" /> {t("Remove photo")}</label>}
                      {error && <p role="alert" className="red-ink">{t(error)}</p>}
                      <p className="caption">{t("Saved on this browser only.")}</p>
                      <div className="pair"><button className="btn primary sm" disabled={saving}>{t("Save")}</button><button type="button" className="btn sm" disabled={saving} onClick={() => setEdit(null)}>{t("Cancel")}</button></div>
                    </form>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {/* Credits only while a credited stock photo is on screen (one photo's licence, CC BY-SA, requires it). */}
      {items.some((item) => hasCreditedPhoto(item.name) && !details[item.id]?.image) && <p className="caption catalog-credits"><a className="catalog-photo-credits" href="/ingredient-photos/credits.txt">{t("Photo credits")}</a></p>}
    </>
  );
}
