"use client";

import { useLanguage } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { productImageLimit, productImageTypes } from "../../retail/product-images";
import { FilePicker, Glyph } from "./view";

export function ProductThumb({ name, src, large = false, compact = false, lazy = !large, failure }: {
  name: string; src?: string | null; large?: boolean; compact?: boolean; lazy?: boolean; failure?: () => void;
}) {
  const [failed, setFailed] = useState<string>();
  const [loaded, setLoaded] = useState<string>();
  const image = src && /^(https:\/\/|\/sample-products\/[a-z-]+\.webp$|data:image\/webp;base64,)/i.test(src) && failed !== src ? src : undefined;
  const letters = name.trim().split(/[\s-]+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toLocaleUpperCase();
  const size = large ? 112 : compact ? 34 : 42;
  return <span className={`rp-op-thumb rp-product-thumb${large ? " rp-product-thumb-large" : ""}${compact ? " rp-product-thumb-compact" : ""}`} aria-hidden="true">
    {(!image || loaded !== image) && <span className="rp-product-monogram">{compact ? letters || "–" : <Glyph name="image" size={large ? 32 : 17} />}</span>}
    {image && <img src={image} alt="" width={size} height={size} loading={lazy ? "lazy" : "eager"} decoding="async" referrerPolicy="no-referrer" onLoad={() => setLoaded(image)} onError={() => { setFailed(image); failure?.(); }} />}
  </span>;
}

export function ProductIdentity({ name, src, detail }: { name: string; src?: string | null; detail?: string }) {
  return <span className="rp-op-product rp-product-identity">
    <ProductThumb name={name} src={src} />
    <span><strong title={name} translate="no">{name}</strong>{detail && <small>{detail}</small>}</span>
  </span>;
}

async function normalizeSamplePhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 40_000_000) throw new Error("This photo is too large to preview.");
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photo preview is unavailable in this browser.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const source = canvas.toDataURL("image/webp", .86);
    if (!source.startsWith("data:image/webp;base64,")) throw new Error("Photo preview is unavailable in this browser.");
    return source;
  } finally { bitmap.close(); }
}

export function ProductImageField({ current, productName, sample = false, upload, busyChange }: {
  current?: string; productName?: string; sample?: boolean; upload?: (file: File, signal: AbortSignal) => Promise<string>;
  busyChange?: (busy: boolean) => void;
}) {
  const { t } = useLanguage();
  const [preview, setPreview] = useState(current);
  const [url, setUrl] = useState(current?.startsWith("https://") ? current : "");
  const [samplePhoto, setSamplePhoto] = useState(current && !current.startsWith("https://") ? current : "");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [broken, setBroken] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); busyChange?.(false); }, [busyChange]);

  async function selectPhoto(file: File) {
    setNotice(""); setError("");
    if (!productImageTypes.some((type) => file.type === type) || !file.size || file.size > productImageLimit) {
      setError("Choose a JPEG, PNG or WebP photo of up to 8 MB.");
      return;
    }
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    busyChange?.(true);
    try {
      const source = sample ? await normalizeSamplePhoto(file) : await upload?.(file, request.signal);
      if (!source || request.signal.aborted) return;
      if (sample) { setSamplePhoto(source); setUrl(""); }
      else setUrl(source);
      setBroken(false);
      setAttempt((value) => value + 1);
      setPreview(source);
      setNotice("Photo is ready. Save the product to apply it.");
    } catch (failure) {
      if (!request.signal.aborted) setError(sample ? "Could not open this photo. Choose a valid JPEG, PNG or WebP." : failure instanceof Error ? failure.message : "The photo could not be uploaded.");
    } finally {
      if (active.current === request && !request.signal.aborted) { setBusy(false); busyChange?.(false); }
    }
  }

  return <div className="rp-product-image-field">
    <ProductThumb key={attempt} name={productName ?? t("Product photo")} src={preview} large failure={() => setBroken(true)} />
    <div className="rp-stack">
      <label className="rp-field">{t("Product photo URL")}<input name="image" type="url" pattern="https://.*" maxLength={2048} value={url} readOnly={busy} onChange={(event) => { setUrl(event.target.value); setNotice(""); }} onBlur={(event) => {
        const source = event.target.validity.valid ? event.target.value.trim() || samplePhoto : "";
        if (source !== preview) {
          setBroken(false);
          setAttempt((value) => value + 1);
          setPreview(source);
        }
      }} placeholder="https://…" /><small>{t("Use an HTTPS photo of the exact brand, pack size and variant.")}</small></label>
      {sample && <input type="hidden" name="sample-image" value={samplePhoto} />}
      {(sample || upload) && <FilePicker label={t("Upload product photo")} accept={productImageTypes.join(",")} disabled={busy}
        description={t(sample ? "The upload is kept for this sample session." : "JPEG, PNG or WebP up to 8 MB.")} onSelect={(file) => { void selectPhoto(file); }} />}
      {busy && <p role="status">{t(sample ? "Preparing photo…" : "Uploading photo…")}</p>}
      {error && <p className="rp-inline-error" role="alert">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      {broken && <div className="rp-actions"><span role="status">{t("This image could not be loaded.")}</span><button className="rp-btn rp-outline" type="button" onClick={() => { setBroken(false); setAttempt((value) => value + 1); }}>{t("Reload image")}</button></div>}
    </div>
  </div>;
}
