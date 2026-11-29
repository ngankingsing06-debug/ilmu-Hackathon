/**
 * Photos kept as evidence: the invoice, the goods and the label of a Delivery, so a Return can show
 * the Supplier what was wrong (review round 5, I-5; grilling-log Q23: the photo goes as a link).
 * Two stores behind one interface: a folder on disk (local and a long-running server) and Supabase
 * Storage (production, ADR-0004). A photo is saved once under a new ref; nothing is overwritten.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface PhotoStore {
  /** Keep a camera photo; returns its ref (`YYYY-MM-DD/<kind>-<random>.jpg`), which Delivery lines and Returns store. */
  save(input: { dataUri: string; takenAt: string; kind: "invoice" | "goods" | "label" }): Promise<string>;
  /** The photo, or null when there is none under that ref. */
  read(ref: string): Promise<{ contentType: string; bytes: Buffer } | null>;
  /** A link the Supplier can open without signing in, valid for `days`. */
  link(ref: string, input: { days: number }): Promise<string>;
}

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png" };
const REF = /^\d{4}-\d{2}-\d{2}\/(invoice|goods|label)-[a-z0-9]{16}\.(jpg|png)$/;

function decode(dataUri: string): { contentType: string; bytes: Buffer; extension: string } {
  const m = dataUri.match(/^data:([a-z/+.-]+);base64,(.*)$/s);
  const extension = m ? TYPES[m[1]!] : undefined;
  if (!m || !extension) throw new Error("Only JPEG or PNG photos can be kept");
  const bytes = Buffer.from(m[2]!, "base64");
  if (bytes.length > MAX_BYTES) throw new Error("This photo is larger than 5 MB: take it again at a lower resolution");
  // The label can say image/jpeg over any bytes: check the file's own signature too.
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (!(extension === "jpg" ? jpeg : png)) throw new Error("Only JPEG or PNG photos can be kept");
  return { contentType: m[1]!, bytes, extension };
}

const newRef = (takenAt: string, kind: string, extension: string) => {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(takenAt));
  const id = [...randomBytes(16)].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
  return `${day}/${kind}-${id}.${extension}`;
};

/** Photos in a folder. A ref is checked against its pattern, so it can never reach outside `dir`. */
export function diskPhotos({ dir, publicUrl }: { dir: string; publicUrl?: (ref: string) => string }): PhotoStore {
  return {
    async save({ dataUri, takenAt, kind }) {
      const photo = decode(dataUri);
      const ref = newRef(takenAt, kind, photo.extension);
      await mkdir(path.join(dir, path.dirname(ref)), { recursive: true });
      await writeFile(path.join(dir, ref), photo.bytes, { flag: "wx" });
      return ref;
    },
    async read(ref) {
      if (!REF.test(ref)) return null;
      try {
        return { contentType: ref.endsWith(".png") ? "image/png" : "image/jpeg", bytes: await readFile(path.join(dir, ref)) };
      } catch {
        return null;
      }
    },
    async link(ref) {
      if (!publicUrl) throw new Error("Photos on disk have no link for Suppliers: set up Supabase Storage");
      return publicUrl(ref);
    },
  };
}

/** Photos in a private Supabase Storage bucket, through its REST API (the service key stays on the server). */
export function supabasePhotos({
  url,
  serviceKey,
  bucket,
  fetch = globalThis.fetch,
}: {
  url: string;
  serviceKey: string;
  bucket: string;
  fetch?: typeof globalThis.fetch;
}): PhotoStore {
  const base = `${url.replace(/\/$/, "")}/storage/v1`;
  const headers = { authorization: `Bearer ${serviceKey}`, apikey: serviceKey };
  const ask = async (route: string, init: RequestInit) => {
    const response = await fetch(`${base}${route}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) } });
    if (!response.ok) throw new Error(`Supabase Storage answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    return response;
  };
  return {
    async save({ dataUri, takenAt, kind }) {
      const photo = decode(dataUri);
      const ref = newRef(takenAt, kind, photo.extension);
      await ask(`/object/${bucket}/${ref}`, { method: "POST", body: new Uint8Array(photo.bytes), headers: { "content-type": photo.contentType, "x-upsert": "false" } });
      return ref;
    },
    async read(ref) {
      if (!REF.test(ref)) return null;
      try {
        const response = await ask(`/object/authenticated/${bucket}/${ref}`, { method: "GET" });
        return { contentType: response.headers.get("content-type") ?? "image/jpeg", bytes: Buffer.from(await response.arrayBuffer()) };
      } catch {
        return null;
      }
    },
    async link(ref, { days }) {
      if (!REF.test(ref)) throw new Error(`No photo is kept under ${ref}`);
      const response = await ask(`/object/sign/${bucket}/${ref}`, {
        method: "POST",
        body: JSON.stringify({ expiresIn: days * 24 * 3600 }),
        headers: { "content-type": "application/json" },
      });
      const { signedURL } = (await response.json()) as { signedURL: string };
      return `${base}${signedURL}`;
    },
  };
}
