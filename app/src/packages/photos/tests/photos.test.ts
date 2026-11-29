// Photos kept as evidence (review round 5, I-5; grilling-log Q23: return photos are sent as a link).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { diskPhotos, supabasePhotos } from "../index.js";

const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64")}`;
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("photos on disk", () => {
  const dir = () => {
    const d = mkdtempSync(path.join(tmpdir(), "rp-photos-"));
    dirs.push(d);
    return d;
  };

  test("a saved photo comes back byte for byte under the ref it was given", async () => {
    const photos = diskPhotos({ dir: dir() });
    const ref = await photos.save({ dataUri: JPEG, takenAt: "2026-12-02T09:10:00+08:00", kind: "goods" });
    expect(ref).toMatch(/^2026-12-02\/goods-[a-z0-9]{16}\.jpg$/);
    expect(await photos.read(ref)).toEqual({ contentType: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) });
  });

  test("only JPEG and PNG pictures are kept, and a ref cannot point outside the folder", async () => {
    const photos = diskPhotos({ dir: dir() });
    await expect(photos.save({ dataUri: "data:text/html;base64,PGgxPg==", takenAt: "2026-12-02T09:10:00+08:00", kind: "goods" })).rejects.toThrow(
      "Only JPEG or PNG photos",
    );
    expect(await photos.read("../../etc/passwd")).toBeNull();
    expect(await photos.read("2026-12-02/goods-0000000000000000.jpg")).toBeNull();
  });

  test("the bytes must be a JPEG or PNG, whatever the data URI says (round 6)", async () => {
    const photos = diskPhotos({ dir: dir() });
    const html = `data:image/jpeg;base64,${Buffer.from("<html><script>alert(1)</script>").toString("base64")}`;
    await expect(photos.save({ dataUri: html, takenAt: "2026-12-02T09:10:00+08:00", kind: "goods" })).rejects.toThrow("Only JPEG or PNG photos");
  });

  test("a photo larger than 5 MB is refused", async () => {
    const photos = diskPhotos({ dir: dir() });
    const big = `data:image/jpeg;base64,${Buffer.alloc(5 * 1024 * 1024 + 1, 1).toString("base64")}`;
    await expect(photos.save({ dataUri: big, takenAt: "2026-12-02T09:10:00+08:00", kind: "goods" })).rejects.toThrow("larger than 5 MB");
  });
});

describe("photos in Supabase Storage", () => {
  test("upload goes to the bucket path; the Supplier's link is a signed URL valid for 7 days", async () => {
    const calls: { url: string; method: string; body?: unknown; auth?: string | null }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body, auth: new Headers(init.headers).get("authorization") });
      if (url.includes("/object/sign/")) return new Response(JSON.stringify({ signedURL: "/object/sign/evidence/2026-12-02/x.jpg?token=abc" }), { status: 200 });
      return new Response("{}", { status: 200 });
    }) as typeof globalThis.fetch;
    const photos = supabasePhotos({ url: "https://proj.supabase.co", serviceKey: "service-key", bucket: "evidence", fetch });
    const ref = await photos.save({ dataUri: JPEG, takenAt: "2026-12-02T09:10:00+08:00", kind: "goods" });
    expect(calls[0]).toMatchObject({ url: `https://proj.supabase.co/storage/v1/object/evidence/${ref}`, method: "POST", auth: "Bearer service-key" });
    expect(await photos.link(ref, { days: 7 })).toBe("https://proj.supabase.co/storage/v1/object/sign/evidence/2026-12-02/x.jpg?token=abc");
    expect(JSON.parse(String(calls[1]!.body))).toEqual({ expiresIn: 7 * 24 * 3600 });
  });

  test("a refused upload says so", async () => {
    const fetch = (async () => new Response("bucket not found", { status: 404 })) as unknown as typeof globalThis.fetch;
    const photos = supabasePhotos({ url: "https://proj.supabase.co", serviceKey: "k", bucket: "evidence", fetch });
    await expect(photos.save({ dataUri: JPEG, takenAt: "2026-12-02T09:10:00+08:00", kind: "goods" })).rejects.toThrow("Supabase Storage answered 404");
  });
});
