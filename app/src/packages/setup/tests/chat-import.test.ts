// Ticket real-shop/09, criterion 3, and ticket 17's ground-truth checks `quotes.extraction` and
// `quotes.corrections`: the sample shop's Supplier chats (WhatsApp iOS and Android .txt, Telegram JSON; Malay,
// English, Chinese) become prices with their source lines, corrections replace what they correct, the newest
// price per item becomes the baseline, and the file is not kept.
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { chatImportsFor, type ChatReading } from "../chat.js";
import { importChatExportFile } from "../files.js";
import { parseItemsSheet, parseSuppliersSheet, setupFor } from "../index.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
type Quote = { id: string; supplier: string; file: string; line: number | null; messageId: number | null; product: string; unitPrice: number; statedPrice: number; per: string; validUntil: string | null; variants: string[]; supersedes: string | null };
const quotes: Quote[] = JSON.parse(shop.files["ground-truth.json"]!).quotes;
const chats = Object.keys(shop.files).filter((f) => f.startsWith("chats/"));
const NOW = "2026-12-06T21:00:00+08:00";

async function setUp() {
  const db = await openDb();
  const setup = setupFor(db.as(OWNER));
  await setup.suppliers(parseSuppliersSheet(shop.files["setup/suppliers.csv"]!));
  await setup.items(parseItemsSheet(shop.files["setup/items.csv"]!), { stockStartedOn: "2026-12-05" });
  const suppliers = new Map((await db.as(OWNER).query<{ id: number; name: string }>(`select id, name from suppliers`)).map((s) => [s.name, Number(s.id)]));
  return { db, suppliers };
}
const supplierOf = (file: string) => quotes.find((q) => q.file === file)!.supplier;
const bytes = (file: string) => new TextEncoder().encode(shop.files[file]!);
const where = (r: { line: number | null; messageId: number | null }) => r.line ?? `#${r.messageId}`;

describe("the sample shop's Supplier chats become price history", () => {
  let db: Db;
  let suppliers: Map<string, number>;
  const read = new Map<string, ChatReading & { importId: number; baselines: number; fileDeletedAt: string }>();
  beforeAll(async () => {
    ({ db, suppliers } = await setUp());
    const imports = chatImportsFor(db.as(OWNER), { now: () => NOW });
    for (const file of chats) {
      read.set(file, await imports.commit({ supplierId: suppliers.get(supplierOf(file))!, fileName: file.split("/").pop()!, bytes: bytes(file) }));
    }
  }, 120_000);

  test("every chat is read: the shop's own name is found, every message counted", () => {
    expect(chats).toHaveLength(6);
    for (const [file, r] of read) {
      expect([file, r.you]).toEqual([file, "SMP-Owner"]);
      expect(r.messages).toBeGreaterThan(2);
    }
  });

  test("quotes.extraction: every true quote, and nothing else, with its item, unit price and source line (precision and recall 1)", () => {
    const found = [...read.entries()].flatMap(([file, r]) => r.readings.filter((p) => p.status !== "held").map((p) => ({ file, at: where(p), item: p.item, unitPrice: Math.round(p.unitPrice! * 100) / 100 })));
    const truth = quotes.map((q) => ({ file: q.file, at: where(q), item: q.product, unitPrice: Math.round(q.unitPrice * 100) / 100 }));
    const key = (x: { file: string; at: string | number; item: string | null; unitPrice: number }) => `${x.file}|${x.at}|${x.item}|${x.unitPrice.toFixed(2)}`;
    expect(found.map(key).sort()).toEqual(truth.map(key).sort());
    expect([...read.values()].reduce((n, r) => n + r.held, 0)).toBe(0);
  });

  test("each price keeps the words it came from, and the stated number is in them", () => {
    for (const r of read.values()) for (const p of r.readings) expect(p.words.replace(/,/g, "")).toContain(p.statedPrice.toFixed(p.statedPrice % 1 ? 2 : 0).replace(/\.00$/, ""));
  });

  test("quotes.corrections: a price corrected later is replaced, not kept as a second price", () => {
    const corrections = quotes.filter((q) => q.supersedes);
    expect(corrections.length).toBe(2);
    for (const c of corrections) {
      const wrong = quotes.find((q) => q.id === c.supersedes)!;
      const r = read.get(c.file)!;
      const right = r.readings.find((p) => where(p) === where(c))!;
      expect(right.status).toBe("kept");
      expect(r.readings[right.supersedes!]).toMatchObject({ status: "superseded", statedPrice: wrong.statedPrice });
    }
  });

  test("expiry dates written in the message are kept (with and without a year)", () => {
    for (const q of quotes.filter((x) => x.variants.includes("expiry"))) {
      const p = read.get(q.file)!.readings.find((x) => where(x) === where(q) && x.item === q.product)!;
      expect([q.id, p.validUntil]).toEqual([q.id, q.validUntil]);
    }
  });

  test("the newest kept price per item is the baseline (the price on record the agent's holds compare with)", async () => {
    const onRecord = await db.as(OWNER).query<{ supplier: string; item: string; price: number; day: string }>(
      `select s.name as supplier, i.name as item, p.unit_price as price, p.quoted_on::text as day
       from supplier_prices p join suppliers s on s.id = p.supplier_id join ingredients i on i.id = p.ingredient_id`,
    );
    // A price only for N packs and above ("if 5 ctn and above") is not the price for an ordinary order.
    const kept = quotes.filter((q) => !quotes.some((x) => x.supersedes === q.id) && (q as unknown as { minimum: { kind: string } | null }).minimum?.kind !== "packs");
    const newest = new Map<string, Quote>();
    for (const q of kept) {
      const k = `${q.supplier}|${q.product}`;
      const was = newest.get(k);
      const day = (x: Quote) => (x as unknown as { quotedOn: string }).quotedOn;
      // Quotes are listed in the order they were written: a later message is newer; two prices in one
      // message keep the pack price.
      const sameMessage = was && where(was) === where(q);
      if (!was || day(q) > day(was) || (day(q) === day(was) && (!sameMessage || (was.per !== "pack" && q.per === "pack")))) newest.set(k, q);
    }
    expect(onRecord.map((r) => `${r.supplier}|${r.item}|${r.price.toFixed(2)}`).sort()).toEqual(
      [...newest.values()].map((q) => `${q.supplier}|${q.product}|${(Math.round(q.unitPrice * 100) / 100).toFixed(2)}`).sort(),
    );
  });

  test("the file is not kept: only prices and the words they came from", async () => {
    const rows = await db.as(OWNER).query<{ file: string; deleted: Date }>(`select file_name as file, file_deleted_at as deleted from chat_imports`);
    expect(rows).toHaveLength(6);
    for (const r of rows) expect(new Date(r.deleted).toISOString()).toBe("2026-12-06T13:00:00.000Z");
    const columns = await db.as(OWNER).query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'chat_imports'`);
    expect(columns.map((c) => c.column_name).sort()).not.toContain("text");
    await expect(db.as(STAFF).query(`select * from price_history`)).rejects.toThrow(/permission denied/);
  });
});

describe("chat exports from any phone", () => {
  test("a WhatsApp export inside the iPhone .zip, and month/day dates with a 12-hour clock, read the same", async () => {
    const { db, suppliers } = await setUp();
    const imports = chatImportsFor(db.as(OWNER), { now: () => NOW });
    const supplierId = suppliers.get("SMP-Sejuk Dairy Supplies")!;
    const us = [
      "12/01/2025, 2:20 PM - SMP-Owner: Hi Kevin pls quote butter and cream for Dec",
      "12/01/2025, 2:32 PM - Kevin SMP-Sejuk Dairy: Hi boss, Butter unsalted 250g ctn 40pcs RM 208.00, price valid till 31/12/2025",
      "  and cream later",
      "12/13/2025, 9:05 AM - Kevin SMP-Sejuk Dairy: Whipping cream 1L ctn 12 RM 230.40",
    ].join("\n");
    const preview = await imports.preview({ supplierId, fileName: "WhatsApp Chat.txt", bytes: new TextEncoder().encode(us) });
    expect(preview.dateOrder).toBe("mdy");
    expect(preview.readings.map((r) => [r.at, r.line, r.item, r.unitPrice])).toEqual([
      ["2025-12-01T14:32:00+08:00", 2, "SMP-Lembu Emas Unsalted butter 250 g", 5.2],
      ["2025-12-13T09:05:00+08:00", 4, "SMP-Susu Sejuk Whipping cream 1 L", 19.2],
    ].map(([at, line, item, price]) => [at, line, expect.stringContaining(String(item).replace(/^SMP-\S+ /, "")), price]));
    const zip = storedZip("_chat.txt", us);
    expect((await imports.preview({ supplierId, fileName: "WhatsApp Chat - Kevin.zip", bytes: zip })).readings).toEqual(preview.readings);
  });

  test("an unclear pack and a price with no item are held with the reason, never guessed; the shop's own offer is no price", async () => {
    const { db, suppliers } = await setUp();
    const imports = chatImportsFor(db.as(OWNER), { now: () => NOW });
    const text = [
      "[05/01/2026, 09:12:05] SMP-Owner: Salam, boleh tepung kek Mawar 1kg sekotak 12 RM28.00?",
      "[05/01/2026, 09:40:12] Encik Rahim SMP-Seri Jaya: Tepung kek Mawar 1kg sekotak 10 pek RM30.00",
      "[05/01/2026, 09:41:12] Encik Rahim SMP-Seri Jaya: Gula kastor 1kg RM55.00",
      "[05/01/2026, 09:42:12] Encik Rahim SMP-Seri Jaya: Barang baru RM12.00 sebungkus",
    ].join("\n");
    const r = await imports.preview({ supplierId: suppliers.get("SMP-Kilang Tepung Seri Jaya")!, fileName: "chat.txt", bytes: new TextEncoder().encode(text) });
    expect(r.readings.map((p) => [p.status, p.holdReason])).toEqual([
      ["held", "The pack says 10; your list says 12 a pack"],
      ["held", "The pack is not stated"],
      ["held", "No item of yours is named here"],
    ]);
  });

  test("a price only for N cartons and above is history, never the baseline: the price for the least quantity is", async () => {
    const { db, suppliers } = await setUp();
    const imports = chatImportsFor(db.as(OWNER), { now: () => NOW });
    const supplierId = suppliers.get("SMP-Sejuk Dairy Supplies")!;
    const baseline = async () => (await db.as(OWNER).query<{ price: string }>(`select unit_price::text as price from supplier_prices where supplier_id = $1`, [supplierId])).map((p) => p.price);
    const chat = (lines: string[]) => new TextEncoder().encode(lines.join("\n"));
    // Only the tier, and nothing else from them: unclear what a smaller order costs, so no baseline (the first
    // price they quote later is held for the Owner as a first reading).
    const tierOnly = await imports.commit({ supplierId, you: "SMP-Owner", fileName: "tier.txt", bytes: chat([
      "12/01/2025, 2:50 PM - SMP-Owner: Can do RM 200 per ctn for butter? I take 5 ctn",
      "12/01/2025, 3:10 PM - Kevin SMP-Sejuk Dairy: Ok boss butter ctn 40pcs RM 204.00 per ctn if 5 ctn and above",
    ]) });
    expect(tierOnly.readings.map((r) => [r.status, r.unitPrice, r.tier])).toEqual([["kept", 5.1, "5 ctn and above"]]);
    expect(tierOnly.baselines).toBe(0);
    expect(await baseline()).toEqual([]);
    // The price for any quantity, then the tier (newer): the baseline is the price for any quantity.
    const both = await imports.commit({ supplierId, you: "SMP-Owner", fileName: "both.txt", bytes: chat([
      "12/02/2025, 2:20 PM - SMP-Owner: Hi Kevin pls quote butter",
      "12/02/2025, 2:32 PM - Kevin SMP-Sejuk Dairy: Hi boss, Butter unsalted 250g ctn 40pcs RM 208.00",
      "12/02/2025, 2:50 PM - SMP-Owner: Can do RM 200 per ctn for butter? I take 5 ctn",
      "12/02/2025, 3:10 PM - Kevin SMP-Sejuk Dairy: Ok boss RM 204.00 per ctn if 5 ctn and above",
    ]) });
    expect(both.readings.map((r) => [r.unitPrice, r.tier])).toEqual([[5.2, null], [5.1, "5 ctn and above"]]);
    expect(await baseline()).toEqual(["5.20"]);
  });

  test("the team's file import deletes the export once its prices are in; a failed import keeps it", async () => {
    const { db, suppliers } = await setUp();
    const dir = mkdtempSync(join(tmpdir(), "chat-"));
    const path = join(dir, "WhatsApp Chat with SMP-Jem Nanas Mak Teh.txt");
    writeFileSync(path, shop.files["chats/WhatsApp Chat with SMP-Jem Nanas Mak Teh.txt"]!);
    const done = await importChatExportFile(db.as(OWNER), { now: () => NOW }, { path, supplierId: suppliers.get("SMP-Jem Nanas Mak Teh")! });
    expect(done.matched).toBe(4);
    expect(existsSync(path)).toBe(false);
    const bad = join(dir, "notes.txt");
    writeFileSync(bad, "nothing here\n");
    await expect(importChatExportFile(db.as(OWNER), { now: () => NOW }, { path: bad, supplierId: suppliers.get("SMP-Jem Nanas Mak Teh")! })).rejects.toThrow(/No WhatsApp messages/);
    expect(existsSync(bad)).toBe(true);
  });
});

/** A .zip with one stored (uncompressed) file, as a test fixture. */
function storedZip(name: string, text: string): Uint8Array {
  const data = Buffer.from(text, "utf8");
  const file = Buffer.from(name, "utf8");
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 8);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 10);
  central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(file.length, 28); central.writeUInt32LE(0, 42);
  const offset = local.length + file.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + file.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([local, file, data, central, file, end]));
}

function crc32(data: Buffer): number {
  let c = ~0;
  for (const b of data) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
