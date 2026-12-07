"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "./icons";
import { useLanguage } from "./language";
import { translate } from "./locale";
import { thumb } from "./thumbs";
import { productPhoto } from "./product-photos";

export const catalogStorageKey = "stockvia-demo-catalog-details-v1";
export const catalogPhotoChanged = "stockvia:catalog-photo";
export const localImagePattern = /^data:image\/(png|jpeg|webp);base64,/;

const ingredientPhotos = new Map([
  ["Baker's Choice Cake Flour 1 kg", "flour"],
  ["Mill House Cake Flour 1 kg", "flour"],
  ["Sweet Mill Caster Sugar 1 kg", "sugar"],
  ["Cocoa House Dark Chocolate 500 g", "chocolate"],
  ["Dairy Segar Unsalted Butter 250 g", "butter"],
  ["Dairy Segar Whipping Cream 1 L", "cream"],
]);

/** A bundled stock photo (with credits in /ingredient-photos/credits.txt) shows for this product. */
export const hasCreditedPhoto = (name: string) => ingredientPhotos.has(name);

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => { if (!event.key || event.key === catalogStorageKey) listener(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(catalogPhotoChanged, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(catalogPhotoChanged, listener);
  };
}

function findUpload(name: string): string | undefined {
  try {
    const entries = JSON.parse(localStorage.getItem(catalogStorageKey) ?? "{}") as Record<string, { product?: string; image?: string }>;
    const record = Object.values(entries).find(entry => entry?.product === name);
    return typeof record?.image === "string" && localImagePattern.test(record.image) ? record.image : undefined;
  } catch { return undefined; }
}

const noUpload = () => undefined;

function PhotoSource({ name, upload, fallback, illustrative = false, catalog }: { name: string; upload?: string; fallback?: string; illustrative?: boolean; catalog: boolean }) {
  const locale = useLanguage();
  const [failedUpload, setFailedUpload] = useState<string>();
  const [failedDefault, setFailedDefault] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const useUpload = Boolean(upload && upload !== failedUpload);
  const src = useUpload ? upload : failedDefault ? undefined : fallback;
  const alt = useUpload || !illustrative ? name : translate(locale, "Illustrative ingredient photo for {product}", { product: name });
  useEffect(() => {
    // A failed local asset can finish before React attaches its image error handler.
    if (image.current?.complete && image.current.naturalWidth === 0) {
      if (useUpload) setFailedUpload(upload);
      else setFailedDefault(true);
    }
  }, [src, upload, useUpload]);
  // No picture: a blank that keeps grid columns in place (UI polish: a lone "•" read as a stray bullet).
  if (!src && !catalog && !fallback) { const picture = thumb(name); return picture === "•" ? <span className="product-photo none" aria-hidden="true" /> : <>{picture}</>; }
  return (
    <span className="product-photo" aria-hidden={catalog ? undefined : true}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- small local WebP or browser-local data URL
        <img ref={image} src={src} width={catalog ? 72 : 34} height={catalog ? 72 : 34} loading="lazy" decoding="async"
          alt={catalog ? alt : ""}
          onError={() => useUpload ? setFailedUpload(upload) : setFailedDefault(true)} />
      ) : <span role={catalog ? "img" : undefined} aria-label={catalog ? translate(locale, "No product photo") : undefined}><Icon name="box" size={catalog ? 25 : 16} /></span>}
    </span>
  );
}

export function ProductPhoto({ name, upload, catalog = false, knownOnly = false }: {
  name: string; upload?: string; catalog?: boolean; knownOnly?: boolean;
}) {
  const shared = useSyncExternalStore(subscribe, () => catalog ? undefined : findUpload(name), noUpload);
  const local = catalog ? upload : shared;
  const photo = productPhoto(name);
  const kind = ingredientPhotos.get(name);
  if (knownOnly && !photo && !kind && !local) return null;
  return <PhotoSource key={name} name={name} upload={local}
    fallback={photo ?? (kind ? `/ingredient-photos/${kind}.webp` : undefined)} illustrative={!photo && !!kind} catalog={catalog} />;
}

export function ProductLabel({ name }: { name: string }) {
  return <span className="product-label"><ProductPhoto name={name} /><span>{name}</span></span>;
}
