// Ticket real-shop/11, slices 1–2 (spec "Testing Decisions → Customer shop"): the public shop page reads
// bands, never counts; the order function recomputes every price, checks availability and the limits; a
// pickup order is held until closing time and lapses by its timestamp with no job; My order is reached by a
// private token and shows no address or phone; the customer role reads nothing else.
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { CUSTOMER_WEB, OWNER } from "../../db/index.js";
import { CODE_SECRET, FARID, shop } from "./shop.js";
import { pickupCode } from "../index.js";

describe("the shop page", () => {
  test("shows each item with its price and a band, never a count", async () => {
    const s = await shop();
    await s.stock([
      { productId: s.ids.tin, projected: 12, buffer: 2 }, // 10 above the buffer
      { productId: s.ids.board, projected: 6, buffer: 4 }, // 2 above: few left
      { productId: s.ids.mould, projected: 30, buffer: 30 }, // at the buffer: out
      { productId: s.ids.butter, projected: 30, buffer: 6 }, // chilled
    ]);
    const { products } = await s.front.catalogue();
    expect(products.map((p) => [p.name, p.price, p.band, p.orderable])).toEqual([
      ["8in cake board 5 pcs", 6.9, "few", true],
      ["Butter 250 g", 9.9, "same_day", true],
      ["8in round tin", 24.9, "in_stock", true],
      ["Tart mould 5 cm", 1.6, "out", false],
    ]);
    // Nothing a competitor could read the stock from: no projected, buffer or held number on a product.
    for (const p of products) expect(Object.keys(p).sort()).toEqual(["backOn", "band", "category", "chilled", "id", "name", "orderable", "photo", "price"]);
  });

  test("an item held by open orders moves down a band; 'Back Thu' only from a sent Supplier order", async () => {
    const s = await shop();
    await s.stock([{ productId: s.ids.tin, projected: 7, buffer: 2 }, { productId: s.ids.board, projected: 4, buffer: 4 }]);
    const band = async (name: string) => (await s.front.catalogue()).products.find((p) => p.name === name)!;
    expect((await band("8in round tin")).band).toBe("in_stock");
    await s.pickup([{ productId: s.ids.tin, quantity: 3 }]);
    expect((await band("8in round tin")).band).toBe("few"); // 5 − 3 = 2 left to order: about a day's sales
    expect(await band("8in cake board 5 pcs")).toMatchObject({ band: "out", backOn: null });

    // A draft order says nothing; once it is sent with a delivery day, the page says when it is back.
    const [supplier] = await s.owner.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Kedai Bekal', '60123456789') returning id`);
    const [order] = await s.owner.query<{ id: number }>(`insert into purchase_orders (supplier_id, needed_from, deliver_on, status) values ($1, '2026-12-10', '2026-12-10', 'draft') returning id`, [supplier!.id]);
    await s.owner.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) select $1, stock_item_id, 20, 4, 'test' from products where id = $2`, [order!.id, s.ids.board]);
    await s.stock([{ productId: s.ids.board, projected: 4, buffer: 4 }]);
    expect(await band("8in cake board 5 pcs")).toMatchObject({ band: "out", backOn: null });
    await s.owner.query(`update purchase_orders set status = 'sent' where id = $1`, [order!.id]);
    await s.stock([{ productId: s.ids.board, projected: 4, buffer: 4 }]);
    expect(await band("8in cake board 5 pcs")).toMatchObject({ band: "back", backOn: "2026-12-10", orderable: false });
  });

  test("the seller's disclosures, hours, delivery area and slots are public", async () => {
    const s = await shop();
    const info = await s.front.info();
    expect(info).toMatchObject({ onlinePaymentLive: false, businessName: "Bakeware Corner Sdn Bhd", registrationNumber: "201901000000", address: "12, Jalan SS 2/64, Petaling Jaya", phone: "03-0000 0000" });
    expect(info.hours).toHaveLength(6);
    expect(info.hours[0]).toEqual({ weekday: 1, opens: "09:00", closes: "19:00" });
    expect(info.zones).toEqual([{ name: "PJ", from: "46000", to: "47999", fee: 8 }]);
    expect(info.slots[0]).toEqual({ weekday: 1, starts: "16:00", ends: "18:00", orderBy: "14:00" });
  });
});

describe("placing an order", () => {
  test("the server recomputes the total: a request with a changed unit price is charged the real price", async () => {
    const s = await shop();
    // What a tampered browser would send: a price on the line and a total. Neither is read.
    const tampered = { items: [{ productId: s.ids.mould, quantity: 20, unitPrice: 0.01, price: 0.01 }, { productId: s.ids.tin, quantity: 1, unitPrice: 0 }], sets: [], total: 0.2 };
    const placed = await s.front.place({ kind: "pickup", cart: tampered, name: "Aisyah", phone: "012-345 6789", device: "d1", ip: "203.0.113.9" });
    expect(placed).toMatchObject({ orderNumber: "SV-1041", kind: "pickup", total: 56.9, units: 21 }); // 20 × 1.60 + 24.90
    const order = (await s.front.order(placed.token))!;
    expect(order.total).toBe(56.9);
    expect(order.lines).toEqual([
      { name: "Tart mould 5 cm", quantity: 20, lineTotal: 32, inSet: false },
      { name: "8in round tin", quantity: 1, lineTotal: 24.9, inSet: false },
    ]);

    // The same through the database function itself, with prices planted in the cart's JSON.
    const [row] = await s.db.as(CUSTOMER_WEB).query<{ placed: { total: number } | string }>(
      `select place_online_order($1::timestamptz, 'pickup', $2::jsonb, $3::jsonb, '{}'::jsonb, $4, $5, $6) as placed`,
      [s.now(), JSON.stringify({ items: [{ productId: s.ids.tin, quantity: 2, unitPrice: 1, unit_price: 1, price: 1, lineTotal: 2 }] }), JSON.stringify({ name: "Bo", phone: "0123456700" }), "a".repeat(64), "b".repeat(64), "c".repeat(64)],
    );
    const direct = typeof row!.placed === "string" ? JSON.parse(row!.placed) : row!.placed;
    expect(Number(direct.total)).toBe(49.8);
  });

  test("an item at the buffer cannot be ordered; a quantity above the line limit is refused", async () => {
    const s = await shop();
    await s.stock([{ productId: s.ids.tin, projected: 2, buffer: 2 }, { productId: s.ids.mould, projected: 300, buffer: 30 }]);
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 1 }])).rejects.toThrow("8in round tin cannot be ordered online right now");
    await expect(s.pickup([{ productId: s.ids.mould, quantity: 21 }])).rejects.toThrow("One order can take at most 20 of Tart mould 5 cm");
    await expect(s.pickup([{ productId: s.ids.mould, quantity: 0 }])).rejects.toThrow("One order can take at most 20");
    await expect(s.pickup([{ productId: s.ids.mould, quantity: 20 }])).resolves.toMatchObject({ units: 20 });
    // An item's own limit wins over the shop's.
    await s.owner.query(`update web_products set line_limit = 5 where product_id = $1`, [s.ids.mould]);
    await expect(s.pickup([{ productId: s.ids.mould, quantity: 6 }])).rejects.toThrow("at most 5 of Tart mould 5 cm");
    // Something not on the page, an unlisted item and an empty cart.
    await expect(s.pickup([{ productId: 999_999, quantity: 1 }])).rejects.toThrow("no longer on the shop page");
    await s.online.setListed(s.ids.butter, false);
    await expect(s.pickup([{ productId: s.ids.butter, quantity: 1 }])).rejects.toThrow("no longer on the shop page");
    await expect(s.pickup([])).rejects.toThrow("Your cart is empty");
  });

  test("unpaid holds never take more than half of what the shop can sell online", async () => {
    const s = await shop();
    await s.stock([{ productId: s.ids.tin, projected: 12, buffer: 2 }]); // 10 to sell online: at most 5 held unpaid
    await s.pickup([{ productId: s.ids.tin, quantity: 3 }]);
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 3 }])).rejects.toThrow("We cannot hold that many of 8in round tin online");
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 2 }])).resolves.toBeTruthy();
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 1 }])).rejects.toThrow("We cannot hold that many");
  });

  test("limits: one open pickup order per phone and per device; 5 orders an hour per phone, device and IP", async () => {
    const s = await shop();
    const mould = [{ productId: s.ids.mould, quantity: 1 }];
    const first = await s.pickup(mould, { phone: "012-345 6789", device: "phone-a" });
    // The same phone number from another browser, and another number from the same browser.
    await expect(s.pickup(mould, { phone: "+60 12 345 6789", device: "phone-b" })).rejects.toThrow("You already have an order waiting for pickup");
    await expect(s.pickup(mould, { phone: "012-999 0000", device: "phone-a" })).rejects.toThrow("You already have an order waiting for pickup");
    // Once it is cancelled the next one goes through, until five in an hour.
    await s.front.cancel(first.token);
    for (let i = 0; i < 4; i++) await s.front.cancel((await s.pickup(mould, { phone: "012-345 6789" })).token);
    await expect(s.pickup(mould, { phone: "012-345 6789" })).rejects.toThrow("Too many orders in the last hour");
    // Per device and per IP the same, whatever phone number is typed.
    for (let i = 0; i < 5; i++) await s.pickup(mould, { device: "phone-c" }).then((p) => s.front.cancel(p.token));
    await expect(s.pickup(mould, { device: "phone-c" })).rejects.toThrow("Too many orders in the last hour");
    for (let i = 0; i < 5; i++) await s.pickup(mould, { ip: "198.51.100.7" }).then((p) => s.front.cancel(p.token));
    await expect(s.pickup(mould, { ip: "198.51.100.7" })).rejects.toThrow("Too many orders in the last hour");
    // An hour later the phone can order again.
    s.at("2026-12-07T14:13:00+08:00");
    await expect(s.pickup(mould, { phone: "012-345 6789" })).resolves.toBeTruthy();
  });

  test("a name and a Malaysian phone number are needed", async () => {
    const s = await shop();
    const mould = [{ productId: s.ids.mould, quantity: 1 }];
    await expect(s.pickup(mould, { name: "  " })).rejects.toThrow("Enter your name");
    await expect(s.pickup(mould, { phone: "12345" })).rejects.toThrow("Enter a Malaysian phone number");
    // With online payment off there is no courier or Lalamove order to place at all.
    for (const kind of ["courier", "lalamove", ""]) {
      await expect(s.front.place({ kind: kind as never, cart: { items: mould, sets: [] }, name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" }), kind)
        .rejects.toThrow("Only pickup and the shop's own delivery can be ordered now");
    }
    // A carrier delivery paid online (ticket 12) is refused until the Owner switches online payment on.
    await expect(s.front.place({ kind: "delivery" as never, cart: { items: mould, sets: [] }, name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" }))
      .rejects.toThrow("Online payment is not open yet");
    expect(await s.owner.query(`select 1 from online_orders`)).toEqual([]);
  });
});

describe("a pickup hold", () => {
  test("is held until closing time and lapses by its timestamp, with no job running", async () => {
    const s = await shop(); // Mon 1:12 pm, open till 7 pm
    await s.stock([{ productId: s.ids.tin, projected: 4, buffer: 2 }]); // 2 to sell online, 1 may be held unpaid
    const placed = await s.pickup([{ productId: s.ids.tin, quantity: 1 }], { phone: "012-345 6789", device: "phone-a" });
    expect(placed.holdUntil).toBe("2026-12-07T11:00:00.000Z"); // 7:00 pm in Malaysia
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 1 }])).rejects.toThrow("We cannot hold that many");

    s.at("2026-12-07T18:59:00+08:00");
    expect((await s.front.order(placed.token))!.status).toBe("awaiting_payment_at_pickup");
    expect((await s.staff.orders()).map((o) => o.orderNumber)).toEqual(["SV-1041"]);

    // 7:00 pm: nothing ran, yet the order reads as a no-show, Staff no longer list it and the item is free.
    s.at("2026-12-07T19:00:00+08:00");
    expect(await s.front.order(placed.token)).toMatchObject({ status: "cancelled", reason: "no_show", closedAt: "2026-12-07T11:00:00.000Z" });
    expect(await s.staff.orders()).toEqual([]);
    await expect(s.staff.act("SV-1041", "hand_over", { tender: "cash", rungUp: true })).rejects.toThrow("The hold on this order has ended");
    expect((await s.owner.query<{ status: string }>(`select status from online_orders`))[0]!.status).toBe("awaiting_payment_at_pickup"); // no job touched it
    // The same phone and device can reserve again (for tomorrow), and the item is counted as free.
    s.at("2026-12-07T19:05:00+08:00");
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 1 }], { phone: "012-345 6789", device: "phone-a" })).resolves.toMatchObject({ holdUntil: "2026-12-08T11:00:00.000Z" });
  });

  test("follows the opening hours per weekday: at night, with under 2 hours left, and over a closed day", async () => {
    const s = await shop({ at: "2026-12-07T17:00:00+08:00" }); // Mon 5:00 pm: exactly 2 hours left
    expect(await s.front.pickupHold()).toBe("2026-12-07T11:00:00.000Z");
    s.at("2026-12-07T17:01:00+08:00"); // under 2 hours: tomorrow's closing
    expect(await s.front.pickupHold()).toBe("2026-12-08T11:00:00.000Z");
    s.at("2026-12-07T23:30:00+08:00"); // at night: held until the next day's closing
    expect(await s.front.pickupHold()).toBe("2026-12-08T11:00:00.000Z");
    s.at("2026-12-12T18:00:00+08:00"); // Sat 6 pm, closed Sunday: Monday's closing
    expect(await s.front.pickupHold()).toBe("2026-12-14T11:00:00.000Z");
    s.at("2026-12-13T10:00:00+08:00"); // Sunday (closed)
    expect(await s.front.pickupHold()).toBe("2026-12-14T11:00:00.000Z");
    // A short Saturday: 09:00–10:30 has no 2 hours even from opening time, so it never takes a hold.
    await s.online.setHours([{ weekday: 6, opens: "09:00", closes: "10:30" }, { weekday: 1, opens: "09:00", closes: "19:00" }]);
    s.at("2026-12-11T20:00:00+08:00");
    expect(await s.front.pickupHold()).toBe("2026-12-14T11:00:00.000Z");
    // No opening hours at all: no pickup orders.
    await s.online.setHours([]);
    expect(await s.front.pickupHold()).toBeNull();
    await expect(s.pickup([{ productId: s.ids.mould, quantity: 1 }])).rejects.toThrow("The shop is not taking pickup orders right now");
  });
});

describe("My order", () => {
  test("is reached by the private token; shows the status, items and pickup code, never the address or phone", async () => {
    const s = await shop();
    const placed = await s.door([{ productId: s.ids.tin, quantity: 1 }], { name: "Mei Ling", phone: "016-222 1188" });
    expect(placed.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const order = (await s.front.order(placed.token))!;
    expect(order).toMatchObject({ orderNumber: "SV-1041", kind: "door", status: "awaiting_payment_at_door", total: 32.9, deliveryFee: 8, slot: { date: "2026-12-07", starts: "16:00", ends: "18:00" } });
    expect(order.pickupCode).toMatch(/^[0-9]{4}$/);
    const everything = JSON.stringify(order);
    for (const secret of ["Mei Ling", "0162221188", "60162221188", "Jalan 17/29", "46400", placed.token]) expect(everything).not.toContain(secret);
    // The database's own answer to the customer role carries none of it either (not only this package's shape).
    const [raw] = await s.db.as(CUSTOMER_WEB).query<{ status: unknown }>(`select web_order_status($1::timestamptz, $2) as status`, [s.now(), createHash("sha256").update(placed.token).digest("hex")]);
    expect(raw!.status).not.toBeNull();
    for (const secret of ["Mei Ling", "60162221188", "Jalan 17/29", "46400"]) expect(JSON.stringify(raw!.status)).not.toContain(secret);
    // Only the token opens it: the order number, a wrong token and the stored hash do not.
    expect(await s.front.order("SV-1041")).toBeNull();
    expect(await s.front.order("x".repeat(43))).toBeNull();
    const [{ token_hash: hash }] = (await s.owner.query<{ token_hash: string }>(`select token_hash from online_orders`)) as [{ token_hash: string }];
    expect(hash).not.toContain(placed.token);
    expect(await s.front.order(hash)).toBeNull();
    // Staff see the same code without the token (it is derived from the stored hash, not stored).
    expect((await s.staff.orders())[0]!.pickupCode).toBe(order.pickupCode);
    expect(order.pickupCode).toBe(pickupCode(CODE_SECRET, hash));
  });

  test("'I can't come · cancel' releases the hold at once; a second cancel is refused", async () => {
    const s = await shop();
    await s.stock([{ productId: s.ids.tin, projected: 4, buffer: 2 }]);
    const placed = await s.pickup([{ productId: s.ids.tin, quantity: 1 }]);
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 1 }])).rejects.toThrow("We cannot hold that many");
    expect(await s.front.cancel(placed.token)).toMatchObject({ status: "cancelled", reason: "customer" });
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 1 }])).resolves.toBeTruthy();
    await expect(s.front.cancel(placed.token)).rejects.toThrow("This order cannot do that now");
    await expect(s.front.cancel("y".repeat(43))).rejects.toThrow("That order was not found");
  });
});

describe("who may read what", () => {
  test("the customer role reads nothing outside the published view and its functions", async () => {
    const s = await shop();
    await s.pickup([{ productId: s.ids.tin, quantity: 1 }]);
    const web = s.db.as(CUSTOMER_WEB);
    for (const table of ["products", "ingredients", "suppliers", "supplier_prices", "stock_movements", "sales_lines", "web_products", "web_availability", "web_sets",
      "online_orders", "online_order_lines", "online_customers", "reservations", "shop_settings", "shop_hours", "delivery_zones", "users", "agent_events"]) {
      await expect(web.query(`select * from ${table} limit 1`), table).rejects.toThrow(/permission denied/);
    }
    await expect(web.query(`select * from web_sets_published`)).resolves.toEqual([]);
    // The whole list, from the catalog (asked as the tables' owner): one view, seven functions.
    const relations = await s.owner.query<{ name: string }>(
      `select c.relname as name from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'S', 'p')
         and (has_table_privilege('rotipilot_customer_web', c.oid, 'select') or has_table_privilege('rotipilot_customer_web', c.oid, 'update')
              or (c.relkind <> 'S' and (has_table_privilege('rotipilot_customer_web', c.oid, 'insert') or has_table_privilege('rotipilot_customer_web', c.oid, 'delete'))))
       order by 1`,
    );
    expect(relations.map((r) => r.name)).toEqual(["web_sets_published"]);
    const functions = await s.owner.query<{ name: string }>(
      `select p.proname as name from pg_proc p
       where p.pronamespace = 'public'::regnamespace and has_function_privilege('rotipilot_customer_web', p.oid, 'execute') order by 1`,
    );
    expect(functions.map((f) => f.name)).toEqual([
      "cancel_online_order", "online_pickup_hold", "place_online_order",
      // Ticket 15: festival kits in an order and on the page.
      "place_online_order_with_kits", "web_festival_kits",
      // Ticket 12: the cart's weight for the carriers, the quote limit and cache, the options shown, the payment request.
      "web_cart_facts", "web_catalogue", "web_delivery_options", "web_order_status", "web_payment_failed", "web_payment_link",
      "web_quote_ask", "web_quote_cache_get", "web_quote_cache_put", "web_record_payment_request", "web_save_delivery_options", "web_shop",
      // Q56: the customer's own order alerts, by the order's token. Q57: "Pay online now" for a pickup.
      "web_order_alerts", "web_pickup_pay_online",
    ].sort());
    // The Staff functions and the night job are not the customer's to run.
    await expect(web.query(`select staff_online_orders($1::timestamptz)`, [s.now()])).rejects.toThrow(/permission denied/);
    await expect(web.query(`select staff_online_event($1::timestamptz, 'SV-1041', 'hand_over', '{"tender":"cash","rungUp":true}'::jsonb)`, [s.now()])).rejects.toThrow(/permission denied/);
    await expect(web.query(`select delete_expired_online_customers($1::timestamptz)`, [s.now()])).rejects.toThrow(/permission denied/);
  });

  test("nobody updates an order's status directly: not the Owner, Staff or the customer role", async () => {
    const s = await shop();
    await s.pickup([{ productId: s.ids.tin, quantity: 1 }]);
    for (const actor of [OWNER, FARID, CUSTOMER_WEB]) {
      await expect(s.db.as(actor).query(`update online_orders set status = 'picked_up'`), actor.role).rejects.toThrow(/permission denied/);
      await expect(s.db.as(actor).query(`update reservations set released_at = now()`), actor.role).rejects.toThrow(/permission denied/);
      await expect(s.db.as(actor).query(`select online_order_event(now(), 1, 'hand_over', 'staff', 'x', '{"tender":"cash","rungUp":true}'::jsonb)`), actor.role).rejects.toThrow(/permission denied/);
    }
    // Staff have no table of orders or customers to read at all.
    await expect(s.db.as(FARID).query(`select * from online_orders`)).rejects.toThrow(/permission denied/);
    await expect(s.db.as(FARID).query(`select * from online_customers`)).rejects.toThrow(/permission denied/);
  });
});
