// The real shop's migrations since the parity run was last written (0036 over-delivery, 0037 report inputs, 0038
// the 12-hour reminder, 0039 sample-shop orders, 0040 SST per Supplier) on a Postgres server the way Supabase runs
// them: a connection user that is not a superuser, plus Supabase's API roles. The same story runs on PGlite every
// time (so the story itself is checked) and on Postgres when TEST_POSTGRES_URL is set (a user that may create
// databases, e.g. the Docker container in result/research/2026-11-29-supabase-adapter.md). Build review round 2,
// important 3: the parity tests cover the new migrations.
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, openPostgres, OWNER, type Db } from "../../db/index.js";
import { ordersFor } from "../../purchasing/orders.js";
import { sampleDataFor } from "../../sample-data/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { openShopStore } from "../shop.js";

const PG_URL = process.env.TEST_POSTGRES_URL;
const opened: Db[] = [];
const created: string[] = [];

/** A fresh database owned by the test user, with the default grants Supabase gives its API roles. */
async function freshPostgres(): Promise<Db> {
  const name = `rotipilot_shop_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: PG_URL });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();
  created.push(name);
  const url = PG_URL!.replace(/\/[^/?]*(\?|$)/, `/${name}$1`);
  const setup = new pg.Client({ connectionString: url });
  await setup.connect();
  for (const kind of ["tables", "sequences", "functions"]) await setup.query(`alter default privileges in schema public grant all on ${kind} to anon, authenticated`);
  await setup.end();
  const db = await openPostgres({ url });
  opened.push(db);
  return db;
}

afterAll(async () => {
  for (const db of opened) await db.close();
  if (!PG_URL) return;
  const admin = new pg.Client({ connectionString: PG_URL });
  await admin.connect();
  for (const name of created) await admin.query(`drop database if exists ${name} with (force)`);
  await admin.end();
});

const sample = generateSampleShop({ seed: DEFAULT_SEED });
const ENGINES: [string, () => Promise<Db>][] = [["PGlite", () => openDb()], ...(PG_URL ? [["Postgres", freshPostgres] as [string, () => Promise<Db>]] : [])];

describe.each(ENGINES)("the real shop's newer migrations on %s", (_engine, open) => {
  it("0039: sample-shop orders are marked and the switch removes them", { timeout: 120_000 }, async () => {
    const db = await open();
    const store = await openShopStore({ db, now: () => new Date("2026-12-07T05:12:00Z"), env: { STOCKVIA_SAMPLE_ORDERS: "1" } });
    const setup = store.setup();
    await setup.suppliersSheet(sample.files["setup/suppliers.csv"]!);
    await setup.itemsSheet(sample.files["setup/items.csv"]!, "2026-12-05");
    await setup.openingStock(sample.files["setup/opening-stock.csv"]!, "2026-12-05");
    await db.as(OWNER).query(`update products p set price = x.price from unnest($1::text[], $2::numeric[]) x(name, price) where p.name = x.name`,
      [sample.products.map((p) => p.name), sample.products.map((p) => p.price)]);
    const item = (await store.online.front.catalogue()).products.find((p) => p.orderable)!;
    await store.online.front.place({ kind: "pickup", cart: { items: [{ productId: item.id, quantity: 1 }], sets: [] }, name: "Juri Satu", phone: "012-345 6789", device: "d1", ip: "203.0.113.1" });
    expect(await db.as(OWNER).query(`select sample from online_orders`)).toEqual([{ sample: true }]);
    await sampleDataFor(db.as(OWNER)).remove();
    expect(await db.as(OWNER).query(`select count(*)::int as n from online_orders`)).toEqual([{ n: 0 }]);
  });

  it("0037: a write by the Owner's role is noted once per transaction as a report input; the beacon's writes are not", async () => {
    const db = await open();
    const o = db.as(OWNER);
    const count = async () => Number((await o.query<{ n: number }>(`select count(*)::int as n from report_input_changes`))[0]!.n);
    const before = await count();
    await o.transaction(async (tx) => {
      await tx.query(`insert into ingredients (name, unit) values ('Cake box 8in', 'pcs')`);
      await tx.query(`insert into ingredients (name, unit) values ('Cake board 8in', 'pcs')`);
    });
    expect(await count()).toBe(before + 1);
    await o.query(`insert into users (name, role) values ('Aina', 'staff')`);
    expect(await count()).toBe(before + 1);
  });

  it("0041: each report input is noted once per transaction under its table's name, so sales can be told from orders", async () => {
    const db = await open();
    const o = db.as(OWNER);
    const noted = async (after: number) =>
      (await o.query<{ source: string }>(`select source from report_input_changes where id > $1 order by id`, [after])).map((r) => r.source);
    const [{ last }] = await o.query<{ last: number }>(`select coalesce(max(id), 0)::int as last from report_input_changes`) as [{ last: number }];
    await o.transaction(async (tx) => {
      await tx.query(`insert into ingredients (name, unit) values ('Cake box 9in', 'pcs')`);
      await tx.query(`insert into ingredients (name, unit) values ('Cake board 9in', 'pcs')`);
      await tx.query(`insert into festive_days (day, name, factor) values ('2027-02-17', 'Bench', 1.2)`);
    });
    expect(await noted(last)).toEqual(["ingredients", "festive_days"]);
  });

  it("0036, 0038, 0040: over 1.5 × the order is refused at the count; the 12-hour reminder and SST per Supplier run", { timeout: 60_000 }, async () => {
    const db = await open();
    const o = db.as(OWNER);
    const [s] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Supplier B', '60111000002', 2) returning id`);
    const supplier = Number(s!.id);
    const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ('Butter 250 g', 'pcs', $1) returning id`, [supplier]);
    const butter = Number(i!.id);
    await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack) values ($1, $2, $3, 40)`, [supplier, butter, ["butter unsalted 250g", "butter"]]);
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 8.7, '2026-11-20')`, [supplier, butter]);
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 9.5)`, [butter]);
    let clock = new Date("2026-12-04T01:02:00Z");
    const ports = memoryConnections();
    const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging });

    // 0038: asked on Telegram, no reply for a day → one reminder in shop hours.
    const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
    const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
    await store.telegram.receive(hook({ updateId: 1, chatId: "42", messageId: "1", text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
    const loop = store.negotiation();
    await loop.start({ needBy: "2026-12-10", lines: [{ ingredientId: butter, quantity: 24 }] });
    clock = new Date("2026-12-05T01:32:00Z");
    expect(await loop.chase()).toEqual({ chased: 1 });
    expect(await loop.chase()).toEqual({ chased: 0 });

    // 0040: their reply says SST: it is on record for them.
    await store.telegram.receive(hook({ updateId: 2, chatId: "42", messageId: "2", text: "butter unsalted 250g RM8.70/pc, harga termasuk SST. Hantar Rabu.", startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
    expect(await o.query(`select sst_basis from suppliers where id = $1`, [supplier])).toEqual([{ sst_basis: "included" }]);
    clock = new Date("2026-12-10T03:20:00Z");
    // 0036, on the delivery day: Staff's count of 37 against 24 ordered is refused by the trigger, as the Owner's would be.
    const orderId = await ordersFor(o).place({
      supplierId: supplier, neededFrom: "2026-12-10", deliverOn: "2026-12-10", at: "2026-12-04T10:12:00+08:00",
      lines: [{ ingredientId: butter, quantity: 24, unitPrice: 8.9, explanation: "agreed" }],
    });
    const key = `order-${orderId}`;
    const line = (await store.staff("Aina").receiving.skipInvoice(key)).lines[0]!;
    await expect(store.staff("Aina").receiving.chooseArrived(key, line.id, 37)).rejects.toThrow("More than 1.5 × the order is a typing error");
  });

  it("two Yes taps at once to two Suppliers offering the same item: it is ordered once (the check runs inside the transaction)", { timeout: 60_000 }, async () => {
    const db = await open();
    const o = db.as(OWNER);
    const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit) values ('Butter 250 g', 'pcs') returning id`);
    const butter = Number(i!.id);
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 9.5)`, [butter]);
    const ports = memoryConnections();
    const clock = new Date("2026-12-04T01:02:00Z");
    const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging });
    const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
    const chats: string[] = [];
    let update = 10;
    for (const [k, name] of [["2", "Supplier B"], ["3", "Supplier C"]] as const) {
      const [s] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ($1, $2, 2) returning id`, [name, `6011100000${k}`]);
      await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, units_per_pack) values ($1, $2, $3, 40)`, [s!.id, butter, ["butter unsalted 250g", "butter"]]);
      await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 8.7, '2026-11-20')`, [s!.id, butter]);
      await agentEventsFor(o).record({ kind: "read", by: "agent", at: "2026-11-20T10:00:00+08:00", counts: { replies: 1 }, subject: { supplierId: Number(s!.id) } });
      const code = new URL((await store.owner().suppliers.makeLink(Number(s!.id))).link).searchParams.get("start")!;
      await store.telegram.receive(hook({ updateId: ++update, chatId: `4${k}`, messageId: String(update), text: `/start ${code}`, startCode: code, from: name, sentAt: null, files: [] }));
      chats.push(`4${k}`);
    }
    await o.query(`update ingredients set default_supplier_id = (select min(id) from suppliers) where id = $1`, [butter]);
    const loop = store.negotiation();
    const started = await loop.start({ needBy: "2026-12-10", lines: [{ ingredientId: butter, quantity: 24 }] });
    expect(started.asked).toHaveLength(2);
    for (const chat of chats) {
      await store.telegram.receive(hook({ updateId: ++update, chatId: chat, messageId: String(update), text: "butter unsalted 250g RM8.70/pc, harga termasuk SST. Hantar 7/12.", startCode: null, from: chat, sentAt: null, files: [] }));
    }
    const ready = (await loop.board()).ready;
    expect(ready).toHaveLength(2);
    const outcomes = await Promise.allSettled(ready.map((card) => loop.yes(card.id)));
    expect(outcomes.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await o.query(`select count(*)::int as n from purchase_order_lines where ingredient_id = $1`, [butter])).toEqual([{ n: 1 }]);
  });
});
