"use client";
import { useEffect, useState, type FormEvent } from "react";
import type { CatalogRow } from "../packages/screens/index";
import { useLanguage } from "./language";
import { translate } from "./locale";
import { catalogPhotoChanged, catalogStorageKey, localImagePattern, ProductPhoto } from "./product-photo";

type Details = { sku: string; barcode: string; image?: string; product?: string };
const empty: Details = { sku: "", barcode: "" };
const inputTypes = ["image/png", "image/jpeg", "image/webp"];
const validLocalRecord = (data: unknown): data is Details =>
  !!data && typeof data === "object" && "sku" in data && typeof data.sku === "string" && "barcode" in data && typeof data.barcode === "string" &&
  (!("image" in data) || (typeof data.image === "string" && localImagePattern.test(data.image)));

export function Catalog({ items, initialSearch = "" }: { items: CatalogRow[]; initialSearch?: string }) {
  const locale = useLanguage();
  const t = (text: string) => translate(locale, text);
  const [details, setDetails] = useState<Record<number, Details>>({});
  const [search, setSearch] = useState(initialSearch);
  const [category, setCategory] = useState("");
  const [stock, setStock] = useState("");
  const [edit, setEdit] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const categories = [...new Set(items.flatMap((item) => item.category ? [item.category] : []))];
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
    ))) return setError("This SKU or barcode is already in use.");
    let image = data.has("remove") ? undefined : details[id]?.image;
    setSaving(true);
    setError("");
    try {
      if (file instanceof File && file.size > 0) {
        if (file.size > 400 * 1024 || !inputTypes.includes(file.type)) {
          setError("Select a PNG, JPEG or WebP image up to 400 KB.");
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
      setError("Could not save the details in this browser.");
    } finally {
      setSaving(false);
    }
  }

  const searchTerms = search.trim().toLowerCase().split(/\s+/);
  const filtered = items.filter((item) => {
    const local = details[item.id] ?? empty;
    const text = [item.name, item.brand, item.variant, item.packaging, item.category, local.sku, local.barcode].join(" ").toLowerCase();
    const searchable = text.replace(/\s+/g, "");
    return searchTerms.every((term) => searchable.includes(term)) && (!category || item.category === category) &&
      (!stock || (stock === "out" ? item.available <= 0 : stock === "low" ? item.available > 0 && item.available <= item.safety : item.available > item.safety));
  });

  return (
    <>
      <p className="caption">{t("Image and identifier edits are saved in this browser only.")}{" "}
        <a className="catalog-photo-credits" href="/ingredient-photos/credits.txt">{t("Photo credits")}</a>
      </p>
      <div className="manage-filters">
        <label>{t("Search products")}<input className="field" type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label>{t("Category")}<select className="field" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">{t("All categories")}</option>
          {categories.map((name) => <option key={name}>{name}</option>)}
        </select></label>
        <label>{t("Availability")}<select className="field" value={stock} onChange={(event) => setStock(event.target.value)}>
          <option value="">{t("All stock states")}</option>
          <option value="stock">{t("In stock")}</option><option value="low">{t("Low stock")}</option><option value="out">{t("Out of stock")}</option>
        </select></label>
      </div>
      {!filtered.length && <p className="card">{t("No matching products.")}</p>}
      <ul className="list catalog-grid">
        {filtered.map((item) => {
          const local = details[item.id] ?? empty;
          return (
            <li className="card catalog-item" id={`product-${item.id}`} key={item.id}>
              <div className="catalog-heading">
                <div className="catalog-image"><ProductPhoto name={item.name} upload={local.image} catalog /></div>
                <div className="catalog-product-name">
                  {item.brand && <p className="caption catalog-brand">{item.brand}</p>}
                  <h2 className="heading">
                    {item.variant || item.name}
                    {item.packaging && <> <span className="catalog-pack">· {item.packaging}</span></>}
                  </h2>
                </div>
              </div>
              <dl className="catalog-facts">
                <div><dt>{t("SKU")}</dt><dd>{local.sku || t("Unassigned")}</dd></div>
                <div><dt>{t("Barcode")}</dt><dd>{local.barcode || t("Unassigned")}</dd></div>
                <div><dt>{t("Case size")}</dt><dd>{item.caseSize}</dd></div>
                <div><dt>{t("On hand")}</dt><dd>{item.onHand}</dd></div>
                <div><dt>{t("Sellable")}</dt><dd>{item.available}</dd></div>
              </dl>
              {/* Always open (user, 2026-12-07): the batches are short, a tap to see them was one tap too many. */}
              <div className="caption catalog-batches"><p className="catalog-batches-title">{t("Expiry and batches")}</p>
                {item.batches.length ? <ul className="list">{item.batches.map(({ date, count }) => <li key={date}>{date || t("No expiry date")} · {count}</li>)}</ul> : <p>{t("No remaining batches")}</p>}
              </div>
              {edit === item.id ? (
                <form className="catalog-form" onSubmit={(event) => void save(event, item.id, item.name)}>
                  <label>{t("SKU")}<input name="sku" className="field" defaultValue={local.sku} maxLength={40} /></label>
                  <label>{t("Barcode")}<input name="barcode" className="field" inputMode="numeric" pattern="[0-9]{1,32}" defaultValue={local.barcode} maxLength={32} /></label>
                  <label>{t("Product image")}<input name="image" type="file" accept={inputTypes.join(",")} /></label>
                  {local.image && <label><input name="remove" type="checkbox" /> {t("Remove image")}</label>}
                  {error && <p role="alert" className="red-ink">{t(error)}</p>}
                  <div className="pair"><button className="btn primary sm" disabled={saving}>{t("Save details")}</button><button type="button" className="btn sm" disabled={saving} onClick={() => setEdit(null)}>{t("Cancel")}</button></div>
                </form>
              ) : <button type="button" className="btn quiet text-btn" onClick={() => { setEdit(item.id); setError(""); }}>{t("Edit local details")}</button>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
