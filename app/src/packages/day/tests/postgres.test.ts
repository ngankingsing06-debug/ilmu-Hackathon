// The same bakery day on a real Postgres server, the way Supabase runs it: a connection user that is
// not a superuser, plus Supabase's API roles (`anon`, `authenticated`). Runs only when
// TEST_POSTGRES_URL is set (a user that may create databases), e.g. the local Docker container in
// result/research/2026-11-29-supabase-adapter.md. Without it the whole file is skipped.
import pg from "pg";
import { afterAll, describe, expect, test } from "vitest";
import { openDb, openPostgres, OWNER, STAFF, type Db } from "../../db/index.js";
import { DEMO, DEMO_PHOTOS, demoPosCsvForToday, seedDemoBakery } from "../../demo-bakery/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";
import { enrolledTill } from "./helpers.js";

const URL = process.env.TEST_POSTGRES_URL;
const opened: Db[] = [];
const created: string[] = [];

/** A fresh database owned by the test user, with the default grants Supabase gives its API roles. */
async function freshPostgres(options: { migrate?: boolean } = {}): Promise<{ db: Db; url: string }> {
  const name = `rotipilot_t_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: URL });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();
  created.push(name);
  const url = URL!.replace(/\/[^/?]*(\?|$)/, `/${name}$1`);
  const setup = new pg.Client({ connectionString: url });
  await setup.connect();
  for (const kind of ["tables", "sequences", "functions"]) {
    await setup.query(`alter default privileges in schema public grant all on ${kind} to anon, authenticated`);
  }
  await setup.end();
  const db = await openPostgres({ url, ...options });
  opened.push(db);
  return { db, url };
}

afterAll(async () => {
  for (const db of opened) await db.close();
  if (!URL) return;
  const admin = new pg.Client({ connectionString: URL });
  await admin.connect();
  for (const name of created) await admin.query(`drop database if exists ${name} with (force)`);
  await admin.end();
});

/** The demo day of `npm run simulate`, as data. */
async function runDay(db: Db) {
  const ids = await seedDemoBakery(db);
  const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS), name: DEMO.bakeryName });
  await bakery.bakePlan(STAFF).confirm(DEMO.today, { at: `${DEMO.today}T06:30:00+08:00` });
  const r = bakery.receiving(STAFF);
  const eggs = await r.start({ supplierId: ids.supplierId["Ladang Telur"]!, receivedAt: `${DEMO.today}T09:10:00+08:00` });
  await r.readInvoice(eggs, { ref: "eggs-invoice.jpg" });
  await r.inspectGoods(eggs, { ref: "eggs-goods.jpg" });
  for (const l of (await r.get(eggs)).lines) await r.confirmLine(l.id, { rejectedQuantity: 6 });
  await r.close(eggs);
  const imported = await bakery.sales(OWNER).importPosCsv(demoPosCsvForToday());
  const summary = await bakery.sales(OWNER).daySummary(DEMO.today);
  const plan = (await bakery.planning(OWNER).planBakeDay(DEMO.tomorrow)).map((p) => [p.product, p.planned, p.forecast.reasons]);
  const orders = await bakery.orders(OWNER).suggest({ from: DEMO.tomorrow, to: DEMO.tomorrow, deliverOn: DEMO.tomorrow });
  const messages = (await bakery.agent(OWNER).orderMessages()).map((m) => m.text);
  const insights = await bakery.insights(OWNER).report({ asOf: DEMO.tomorrow });
  return {
    imported,
    summary,
    plan,
    orders: orders.orders.map(({ id: _, lines, ...o }) => ({ ...o, lines: lines.map(({ id: __, ...l }) => l) })),
    messages,
    insights,
    onHand: await bakery.stock(OWNER).onHand(),
    returns: (await bakery.returns(OWNER).list()).map((x) => [x.ingredient, x.quantity, x.reason, x.status]),
  };
}

describe.skipIf(!URL)("on a Postgres server like Supabase", () => {
  test("a full day gives exactly the same results as on PGlite", { timeout: 120_000 }, async () => {
    const { db } = await freshPostgres();
    const expected = await runDay(await openDb());
    expect(await runDay(db)).toEqual(expected);
  });

  test("the real shop's open (migrate: false) applies no migration; the deploy step does", { timeout: 60_000 }, async () => {
    const { db, url } = await freshPostgres({ migrate: false });
    await expect(db.as(OWNER).query(`select 1 from ingredients`)).rejects.toThrow(/does not exist/);
    const migrated = await openPostgres({ url, migrate: true, maxConnections: 1 });
    opened.push(migrated);
    expect((await db.as(OWNER).query<{ n: number }>(`select count(*)::int as n from ingredients`))[0]!.n).toBe(0);
  });

  test("opening again applies no migration twice", { timeout: 60_000 }, async () => {
    const { url } = await freshPostgres();
    const again = await openPostgres({ url });
    opened.push(again);
    expect((await again.as(OWNER).query<{ n: number }>(`select count(*)::int as n from ingredients`))[0]!.n).toBe(0);
  });

  test("Staff still cannot read prices, and Supabase's API roles get nothing", { timeout: 60_000 }, async () => {
    const { db, url } = await freshPostgres();
    await seedDemoBakery(db);
    await expect(db.as(STAFF).query(`select * from supplier_prices`)).rejects.toThrow(/permission denied/);

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      for (const role of ["anon", "authenticated"]) {
        const open = await client.query<{ what: string }>(
          `select c.relname as what from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege($1, c.oid, 'select')
           union all
           select p.proname from pg_proc p
           where p.pronamespace = 'public'::regnamespace and has_function_privilege($1, p.oid, 'execute')`,
          [role],
        );
        expect([role, open.rows.map((r) => r.what)]).toEqual([role, []]);
      }
    } finally {
      await client.end();
    }
  });

  test("two Waste records of all the stock at once: one is refused, stock never goes below zero (round 4, I6)", { timeout: 60_000 }, async () => {
    const { db } = await freshPostgres();
    const ids = await seedDemoBakery(db);
    const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS) });
    const [cream] = await db.as(OWNER).query<{ id: number; onHand: number }>(
      `select i.id, sum(m.quantity) as "onHand" from ingredients i join stock_movements m on m.ingredient_id = i.id
       where i.id = $1 group by i.id`,
      [ids.ingredientId["Chocolate"] ?? Object.values(ids.ingredientId)[0]],
    );
    const waste = () => bakery.stock(STAFF).waste({ ingredientId: cream!.id, quantity: cream!.onHand, at: `${DEMO.today}T20:00:00+08:00`, reason: "spoiled" });
    // Open eight connections first: new ones take a while to log in, which spaces the attempts out.
    await Promise.all(Array.from({ length: 8 }, () => db.as(OWNER).query(`select pg_sleep(0.2)`)));
    // Eight at once: without a lock several of them read the same stock and all pass.
    const outcomes = await Promise.allSettled(Array.from({ length: 8 }, waste));
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const [after] = await db.as(OWNER).query<{ onHand: number }>(`select sum(quantity) as "onHand" from stock_movements where ingredient_id = $1`, [cream!.id]);
    expect(after!.onHand).toBe(0);
  });

  test("three purchase suggestions at once leave one set of drafts (round 5, I-3)", { timeout: 60_000 }, async () => {
    const { db } = await freshPostgres();
    await seedDemoBakery(db);
    const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS) });
    await bakery.planning(OWNER).planBakeDay(DEMO.tomorrow);
    await Promise.all(Array.from({ length: 3 }, () => db.as(OWNER).query(`select pg_sleep(0.2)`)));
    const suggest = () => bakery.orders(OWNER).suggest({ from: DEMO.tomorrow, to: DEMO.tomorrow, deliverOn: DEMO.tomorrow });
    await Promise.all([suggest(), suggest(), suggest()]);
    const perSupplier = await db.as(OWNER).query<{ n: number }>(`select count(*)::int as n from purchase_orders where status = 'draft' group by supplier_id`);
    expect(perSupplier.every((r) => r.n === 1)).toBe(true);
  });

  test("wrong PINs sent at the same moment: at most 5 are checked (round 5, I-4; real-shop/02)", { timeout: 60_000 }, async () => {
    const { db } = await freshPostgres();
    const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS) });
    const [aina] = await db.as(OWNER).query<{ id: number }>(`insert into users (name, role) values ('Aina', 'staff') returning id`);
    await bakery.auth.setStaffPin(OWNER, { userId: aina!.id, pin: "4821" });
    await Promise.all(Array.from({ length: 8 }, () => db.as(OWNER).query(`select pg_sleep(0.2)`)));
    const at = `${DEMO.today}T09:00:00+08:00`;
    const till = await enrolledTill(bakery.auth, at);
    const results = await Promise.allSettled(Array.from({ length: 30 }, () => bakery.auth.signInStaff({ userId: aina!.id, pin: "0000", at, ...till })));
    expect(results.filter((r) => r.status === "rejected" && String(r.reason).includes("Wrong PIN")).length).toBeLessThanOrEqual(5);
  });

  test("two people confirming the day with different numbers at once: one is refused, stock matches production (round 7, I-4)", { timeout: 60_000 }, async () => {
    const { db } = await freshPostgres();
    await seedDemoBakery(db);
    const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS) });
    await Promise.all(Array.from({ length: 4 }, () => db.as(OWNER).query(`select pg_sleep(0.2)`)));
    const confirm = (n: number, minute: string) =>
      bakery.bakePlan(STAFF).confirm(DEMO.today, { at: `${DEMO.today}T06:${minute}:00+08:00`, changes: { "Kaya roll": n } });
    const outcomes = await Promise.allSettled([confirm(50, "30"), confirm(70, "31")]);
    expect(outcomes.map((o) => o.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [kaya] = await db.as(OWNER).query<{ actual: number; flour: number }>(
      `select b.actual_quantity as actual,
              -(select sum(m.quantity) from stock_movements m join ingredients i on i.id = m.ingredient_id
                where m.kind = 'consumed' and m.product_id = b.product_id and m.production_date = b.bake_date and i.name = 'Flour') as flour
       from bake_plans b join products p on p.id = b.product_id where p.name = 'Kaya roll' and b.bake_date = $1`,
      [DEMO.today],
    );
    const [perRoll] = await db.as(OWNER).query<{ q: number }>(
      `select r.quantity_per_unit as q from recipes r join products p on p.id = r.product_id join ingredients i on i.id = r.ingredient_id
       where p.name = 'Kaya roll' and i.name = 'Flour'`,
    );
    expect(kaya!.flour).toBeCloseTo(kaya!.actual * perRoll!.q, 3);
  });

  test("two people closing the same Delivery at once: one wins, the other is told", { timeout: 60_000 }, async () => {
    const { db } = await freshPostgres();
    const ids = await seedDemoBakery(db);
    const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS) });
    const r = bakery.receiving(STAFF);
    const id = await r.start({ supplierId: ids.supplierId["Ladang Telur"]!, receivedAt: `${DEMO.today}T09:10:00+08:00` });
    await r.readInvoice(id, { ref: "eggs-invoice.jpg" });
    for (const l of (await r.get(id)).lines) await r.confirmLine(l.id, { rejectedQuantity: 0 });
    const outcomes = await Promise.allSettled([r.close(id), r.close(id)]);
    expect(outcomes.map((o) => o.status).sort()).toEqual(["fulfilled", "rejected"]);
    const received = await db.as(OWNER).query<{ n: number }>(`select count(*)::int as n from stock_movements where kind = 'received'`);
    expect(received[0]!.n).toBe((await r.get(id)).lines.length);
  });
});
