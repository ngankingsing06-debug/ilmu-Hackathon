/**
 * The real shop's week as one story (build review round 2 nit: `npm run simulate` ran only the old demo day, and
 * no test walked the shop mode end to end). The sample baking-supplies shop is set up through the Owner's own
 * setup steps on an in-memory database, then: the Buy list priced from the imported chats, the suggested limits
 * confirmed in one tap, quote requests on Telegram, a Supplier's reply read by Stockvia's own reader (no ILMU) and
 * held as its first reading, the Owner's check and Yes, the 12-hour reminder to the Supplier who did not answer,
 * booking-in with the bank-app payment step, and a customer's pickup order that Staff set aside.
 *
 * Every outside service is the in-memory port or the honest stand-in: nothing is sent to anyone, and no model is
 * called. `npm run simulate` prints it; `tests/shop-story.test.ts` checks it.
 *
 *   const story = await runShopStory({ log: console.log });
 */
import { memoryConnections } from "../connections/memory.js";
import { openBakery } from "../day/index.js";
import { openDb, OWNER, type Db } from "../db/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../sample-shop/index.js";
import { mockVision } from "../vision/mock.js";
import { openShopStore, type ShopStore } from "./shop.js";

export interface ShopStory {
  receipts: number;
  buy: { lines: number; pricedSoFar: number | null; unpriced: string[] };
  limitsConfirmed: number;
  asked: { supplier: string; items: number; status: string }[];
  /** The first reply: how it was held, and the order the Owner's Yes placed. */
  held: { supplier: string; kinds: string[] };
  ordered: { supplier: string; orderId: number; total: number };
  chased: number;
  payment: string | null;
  customer: { orderNumber: string; status: string; setAside: boolean };
}

const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;
const rm = (n: number) => `RM ${n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });

/** The receipts to import: every file (the judges' copy: full reports), or the last 10 weeks (all the forecast reads). */
type Receipts = "all" | "recent";

/**
 * The sample shop as a working shop, loaded through the Owner's own setup steps into `db` (the shop's database):
 * Suppliers and items sheets, the opening count, the POS receipts, the six Supplier chats, and the selling prices.
 * For the judges' copy (deploy-checklist §2, with STOCKVIA_SAMPLE_ORDERS=1) and the story below. Every row is
 * `SMP-`, so the switch to the shop's own data removes it. A database with the shop's own products is refused.
 */
export async function loadSampleShopForJudges(
  store: ShopStore, db: Db,
  /**
   * storefront: the judges' copy opens as a whole customer shop (sampleStorefront below): its name and address, recipe
   * kits and "Often bought together". Off for the week's story, which stays as it was.
   */
  options: { receipts?: Receipts; storefront?: boolean } = {},
): Promise<{ suppliers: number; chats: number; receipts: number; lines: number; kits: number; sets: number }> {
  const o = db.as(OWNER);
  const own = await o.query<{ name: string }>(`select name from products where name not like 'SMP-%' order by name limit 3`);
  if (own.length) throw new Error(`This database already has the shop's own products (${own.map((p) => p.name).join(", ")}…): the sample shop is never mixed with a shop's own data`);
  const sample = generateSampleShop({ seed: DEFAULT_SEED });
  const setup = store.setup();
  await setup.suppliersSheet(sample.files["setup/suppliers.csv"]!);
  await setup.itemsSheet(sample.files["setup/items.csv"]!, "2026-12-05");
  await setup.openingStock(sample.files["setup/opening-stock.csv"]!, "2026-12-05");
  const files = options.receipts === "recent"
    ? [sample.files["receipts/receipts-2026-05-01_to_2026-12-04.csv"]!.split(/\r?\n/).filter((line, i) => i === 0 || line.split(",")[1]! >= "2026-09-25").join("\n")]
    : sample.receiptParts.map((f) => sample.files[f]!);
  const sales = openBakery({ db, vision: mockVision({}), retail: true }).sales(OWNER);
  let receipts = 0;
  let lines = 0;
  for (const csv of files) {
    const r = await sales.importPosCsv(csv);
    receipts += r.receipts;
    lines += r.lines;
  }
  const suppliers = await setup.chatSuppliers();
  let chats = 0;
  for (const [file, text] of Object.entries(sample.files).filter(([f]) => f.startsWith("chats/"))) {
    const supplier = suppliers.find((s) => file.replace(/-/g, " ").includes(s.name.replace(/-/g, " ")));
    if (!supplier) continue;
    await setup.importChat({ supplierId: supplier.id, fileName: file.split("/").at(-1)!, bytes: new TextEncoder().encode(text) });
    chats++;
  }
  // The POS product list's selling prices: the shop page shows only priced products.
  await o.query(`update products p set price = x.price from unnest($1::text[], $2::numeric[]) x(name, price) where p.name = x.name and p.price is distinct from x.price`,
    [sample.products.map((p) => p.name), sample.products.map((p) => p.price)]);
  // Their shelves, as the catalogue files them: the customer app groups by shelf, and tins go with bakeware
  // (review 2026-12-07 r1: every product sat on one "Other" shelf). A category the Owner set stays.
  await o.query(`update products p set category = x.category from unnest($1::text[], $2::text[]) x(name, category) where p.name = x.name and p.category is null`,
    [sample.products.map((p) => p.name), sample.products.map((p) => p.category)]);
  const front = options.storefront ? await sampleStorefront(store, db, sample.files["catalogue.csv"]!) : { kits: 0, sets: 0 };
  return { suppliers: suppliers.length, chats, receipts, lines, ...front };
}

/**
 * The judges' copy as a whole customer shop (reviews 2026-12-07 r1, r2), through the Owner's own steps: the shop's
 * name and address (sample, "SMP-"; no phone, so nobody's real number is ever dialled from the demo), the recipe
 * kits, and the two strongest "Often bought together" pairs the receipts show whose items are both on the page
 * (5% off at most the Owner's limit, a POS key so they are paid at the counter).
 */
async function sampleStorefront(store: ShopStore, db: Db, catalogueCsv: string): Promise<{ kits: number; sets: number }> {
  const online = store.online.owner();
  const { settings } = await online.page();
  await online.saveSettings({
    businessName: settings.businessName || "SMP-Bakeware Corner",
    registrationNumber: settings.registrationNumber || "SMP-SAMPLE",
    address: settings.address || "SMP-12, Jalan Contoh 1/2, 47301 Petaling Jaya, Selangor",
    phone: settings.phone,
    lineLimit: settings.lineLimit,
    doorCallAbove: settings.doorCallAbove,
  });
  const kits = await sampleFestivalKits(store, db, catalogueCsv);
  const onPage = new Set((await store.online.front.catalogue()).products.map((p) => p.name));
  const sets = store.sets();
  const page = await sets.page();
  const pairs = [page.found, ...page.more].filter((s) => s !== null && onPage.has(s.a) && onPage.has(s.b)).slice(0, 2);
  for (const [i, s] of pairs.entries()) await sets.publish({ a: s!.a, b: s!.b, discountPercent: Math.min(5, page.cap), posKey: `SMP-SET-${i + 1}` });
  return { kits, sets: pairs.length };
}

/** One line of the catalogue file (quoted fields allowed), by its header's names. */
function catalogueRows(csv: string): Map<string, Record<string, string>> {
  const split = (line: string) => {
    const cells: string[] = [];
    let cell = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { cells.push(cell); cell = ""; } else cell += c;
    }
    return [...cells, cell];
  };
  const [head, ...lines] = csv.trim().split(/\r?\n/);
  const names = split(head!);
  return new Map(lines.map((line) => {
    const cells = split(line);
    const row = Object.fromEntries(names.map((n, i) => [n, cells[i] ?? ""]));
    return [row.product!, row];
  }));
}

const cell = (value: string | number | undefined) => {
  const v = String(value ?? "");
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

/**
 * The judges' copy opens with recipe kits (review 2026-12-07 r1: Home and Recipes were empty, because a kit is shown
 * only while every item in it can be ordered, and the sample shop counts stock for 23 items only). As its Owner
 * would, through the Owner's own steps: the items the two coming festivals' suggested kits need go on the items
 * sheet with an opening count (their Supplier and pack from the catalogue), then every kit that is complete is
 * published with a POS key (paid at the counter), a 5% discount and an estimate of 10 kits. Returns how many.
 */
async function sampleFestivalKits(store: ShopStore, db: Db, catalogueCsv: string): Promise<number> {
  const catalogue = catalogueRows(catalogueCsv);
  const kits = store.kits();
  const festivals = (await kits.page()).festivals.slice(0, 2);
  const suggested = await Promise.all(festivals.map(async (f) => ({ festival: f.id, page: await kits.page({ festival: f.id }) })));

  const managed = new Set((await db.as(OWNER).query<{ name: string }>(`select name from products where stock_item_id is not null`)).map((r) => r.name));
  const needed = [...new Set(suggested.flatMap((s) => s.page.suggestions.flatMap((k) => k.plan.lines.map((l) => l.product.name))))]
    .filter((name) => !managed.has(name) && catalogue.has(name));
  if (needed.length) {
    const rows = needed.map((name) => catalogue.get(name)!);
    const items = ["product,unit,pack_size,supplier,supplier_names,supplier_code,units_per_pack,pack_label,contract,needs_expiry,shelf_days,safety_stock",
      ...rows.map((r) => [r.product, r.unit || "pcs", r.pack_units, r.supplier, "", r.sku_code, r.pack_units, r.pack_label, "no", r.shelf_life_days ? "yes" : "no", r.shelf_life_days, 0].map(cell).join(","))].join("\n");
    // Three cartons on the shelf, counted the day the rest of the sample shop was (its expiry from the shelf life).
    const expiry = (days: string) => (days ? new Date(Date.parse("2026-12-05T00:00:00Z") + Number(days) * 86_400_000).toISOString().slice(0, 10) : "");
    const count = ["product,quantity,expiry", ...rows.map((r) => [r.product, Number(r.pack_units || 1) * 3, expiry(r.shelf_life_days ?? "")].map(cell).join(","))].join("\n");
    const setup = store.setup();
    await setup.itemsSheet(items, "2026-12-05");
    await setup.openingStock(count, "2026-12-05");
  }

  let published = 0;
  for (const { festival } of suggested) {
    const page = await kits.page({ festival });
    for (const s of page.suggestions.filter((k) => k.availability.offered)) {
      await kits.publish({ festival, draft: { recipe: s.plan.recipe }, discountPercent: Math.min(5, page.cap), posKey: `SMP-KIT-${published + 1}`, expectedKits: 10 });
      published++;
    }
  }
  return published;
}

export async function runShopStory(options: { log?: (line: string) => void } = {}): Promise<ShopStory> {
  const log = options.log ?? (() => undefined);
  const sample = generateSampleShop({ seed: DEFAULT_SEED });
  let clock = new Date("2026-12-05T21:00:00+08:00");
  const at = (iso: string) => void (clock = new Date(iso));
  const db = await openDb();
  const ports = memoryConnections();
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "SMP-Bakeware Corner", STOCKVIA_SAMPLE_ORDERS: "1" }, messaging: ports.messaging });
  const o = db.as(OWNER);
  try {
    log("Sat 5 Dec, 21:00  Setup: the Owner's sheets, opening count, POS export and six Supplier chats");
    const imported = await loadSampleShopForJudges(store, db, { receipts: "recent" });
    log(`  ${imported.receipts.toLocaleString("en-MY")} receipts imported; ${imported.chats} Suppliers' chats read into price history`);

    const owner = store.owner();
    const buy = await owner.whatToBuy();
    const lines = buy.orders.flatMap((x) => x.lines);
    log(`  Buy list: ${lines.length} lines, ${buy.total !== null ? rm(buy.total) : `${rm(buy.pricedSoFar ?? 0)} + ${buy.unpriced?.length ?? 0} item without a price`}`);
    const confirmed = await owner.purchasing.confirmSuggestedLimits();
    log(`  Confirm all: ${confirmed.set} limits at the last price + 10%`);

    // Every Supplier on the Buy list taps the shop's Telegram link once (Suppliers are on Telegram only: a message to
    // one who has not tapped waits). The in-memory messaging port stands in for Telegram; the one with most lines answers first.
    const bySupplier = [...buy.orders].filter((x) => !x.contract).sort((a, b) => b.lines.length - a.lines.length).map((x) => x.supplier);
    const ids = new Map<string, { id: number; chat: string }>();
    let update = 1000;
    for (const [k, name] of bySupplier.entries()) {
      const [row] = await o.query<{ id: number }>(`select id from suppliers where name = $1`, [name]);
      const code = new URL((await owner.suppliers.makeLink(Number(row!.id))).link).searchParams.get("start")!;
      const chat = String(700 + k);
      await store.telegram.receive(hook({ updateId: ++update, chatId: chat, messageId: String(update), text: `/start ${code}`, startCode: code, from: name, sentAt: null, files: [] }));
      ids.set(name, { id: Number(row!.id), chat });
    }
    const loop = store.negotiation();
    const asked = await loop.askForQuotes();
    log(`21:10  Ask Suppliers: ${asked.asked.map((a) => `${a.supplier} (${items(a.items.length)}, ${a.status})`).join("; ")}`);

    // Sun 10:15: the first answers on Telegram, every item at its last price, SST included, delivery Monday.
    at("2026-12-06T10:15:00+08:00");
    const first = bySupplier[0]!;
    const waiting = (await loop.board()).waiting.find((c) => c.supplier === first)!;
    const words = await o.query<{ ingredient_id: number; name: string; price: string }>(
      `select si.ingredient_id, si.names[1] as name,
              (select p.unit_price::text from supplier_prices p where p.supplier_id = si.supplier_id and p.ingredient_id = si.ingredient_id order by p.quoted_on desc, p.id desc limit 1) as price
       from supplier_items si where si.supplier_id = $1 and si.ingredient_id = any($2::bigint[])`,
      [ids.get(first)!.id, waiting.lines.map((l) => l.ingredientId)],
    );
    const reply = `${words.filter((w) => w.price !== null).map((w) => `${w.name} RM${Number(w.price).toFixed(2)}/pc`).join(", ")}, harga termasuk SST. Hantar 7/12.`;
    await store.telegram.receive(hook({ updateId: ++update, chatId: ids.get(first)!.chat, messageId: String(update), text: reply, startCode: null, from: first, sentAt: null, files: [] }));
    let card = [...(await loop.board()).ready, ...(await loop.board()).held].find((c) => c.supplier === first)!;
    const kinds = [...new Set(card.lines.map((l) => l.hold?.kind).filter((k): k is NonNullable<typeof k> => Boolean(k)))];
    log(`10:15  ${first} replies on Telegram: "${reply.slice(0, 90)}${reply.length > 90 ? "…" : ""}"`);
    log(`  Read by Stockvia's own reader (no ILMU): ${kinds.length ? `held (${kinds.join(", ")}) for the Owner to check` : "ready"}`);

    // The Owner checks the card: each held line from the price it read (or the last price), then Yes.
    if (!card.canOrderAnyway && card.lines.some((l) => l.status !== "proposed")) {
      const last = new Map(words.map((w) => [Number(w.ingredient_id), Number(w.price)]));
      await loop.enter(card.id, {
        prices: card.lines.filter((l) => l.status !== "proposed").map((l) => ({ ingredientId: l.ingredientId, unitPrice: l.suggested ?? l.unitPrice ?? last.get(l.ingredientId) ?? l.limit })),
        arrivesOn: card.arrivesOn ?? "2026-12-07",
      });
      card = [...(await loop.board()).ready, ...(await loop.board()).held].find((c) => c.id === card.id)!;
    }
    at("2026-12-06T10:20:00+08:00");
    const yes = await loop.yes(card.id, card.status === "held" ? { anyway: true } : {});
    const ordered = (await store.fulfilment().journey(yes.orderId));
    log(`10:20  Owner: Yes → order PO-${String(yes.orderId).padStart(4, "0")} to ${first}, ${rm(card.total ?? 0)}; transport: ${!yes.transport || yes.transport.status === "not_needed" ? "they deliver" : yes.transport.byHand ? "book it by hand" : yes.transport.status}`);

    // Sun 21:10 passed with no word from the others: Monday 9:30, one reminder each.
    at("2026-12-07T09:30:00+08:00");
    const chase = await loop.chase();
    log(`Mon 7 Dec, 09:30  No reply for 12 hours: one reminder each to ${chase.chased} Supplier${chase.chased === 1 ? "" : "s"}`);

    // Monday: the goods arrive as ordered; payment by the bank app (Billplz not connected).
    at("2026-12-07T11:00:00+08:00");
    const dates = Object.fromEntries(ordered.lines.filter((l) => l.needsExpiry).map((l) => [l.ingredientId, ""]));
    const booked = await store.fulfilment().arrivedAsOrdered(yes.orderId, dates);
    const payment = booked.payment?.instructions ?? null;
    log(`11:00  Arrived as ordered: ${payment ?? "nothing to pay"}`);

    // A customer reserves for pickup on the shop's page; Staff set it aside behind the counter.
    at("2026-12-07T13:12:00+08:00");
    await store.online.owner().setHours([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "21:00" })));
    const product = (await store.online.front.catalogue()).products.find((p) => p.orderable)!;
    const placed = await store.online.front.place({ kind: "pickup", cart: { items: [{ productId: product.id, quantity: 2 }], sets: [] }, name: "Juri Satu", phone: "012-345 6789", device: "story", ip: "203.0.113.9" });
    await store.online.staff("Farid").act(placed.orderNumber, "set_aside");
    const [status] = await o.query<{ status: string; set_aside: boolean }>(`select status, set_aside_at is not null as set_aside from online_orders where order_number = $1`, [placed.orderNumber]);
    log(`13:12  Customer order ${placed.orderNumber} (2 × ${product.name}, pickup, pay at the counter) → Staff set it aside: ${status!.set_aside ? "yes" : "no"}`);

    return {
      receipts: imported.receipts,
      buy: { lines: lines.length, pricedSoFar: buy.total ?? buy.pricedSoFar ?? null, unpriced: buy.unpriced ?? [] },
      limitsConfirmed: confirmed.set,
      asked: asked.asked.map((a) => ({ supplier: a.supplier, items: a.items.length, status: a.status })),
      held: { supplier: first, kinds },
      ordered: { supplier: first, orderId: yes.orderId, total: card.total ?? 0 },
      chased: chase.chased,
      payment,
      customer: { orderNumber: placed.orderNumber, status: status!.status, setAside: status!.set_aside },
    };
  } finally {
    await store.close();
  }
}
