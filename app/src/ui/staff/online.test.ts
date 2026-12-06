// Ticket real-shop/11 (spec "Testing Decisions → Customer shop"; grilling-log Q47; DESIGN.md §2): every Staff
// screen rendered with sample data shows "RM" only inside an element marked as the amount to collect, and
// never a cost, revenue, margin or Supplier price.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StaffOrder } from "../../packages/customer-shop/index";
import { DeliveryRun, DoorOrder, OnlineList, PaidOrder, PickupOrder } from "./online";

const NOW = "2026-12-07T05:20:00.000Z";
const act = async () => {};
const base: StaffOrder = {
  orderNumber: "SV-1041", kind: "pickup", status: "awaiting_payment_at_pickup", reason: null, pickupCode: "4831",
  placedAt: "2026-12-07T05:12:00.000Z", holdUntil: "2026-12-07T11:00:00.000Z", setAsideAt: "2026-12-07T05:20:00.000Z", setAsideBy: "Farid", shortNote: null,
  needsCall: false, callReason: null, calledAt: null, outAt: null, paidAt: null, tender: null, rungUpAt: null, slot: null, zone: null,
  lines: [{ name: "Tart mould 5 cm", quantity: 20, posKey: null, chilled: false }, { name: "8in round tin", quantity: 1, posKey: "TIN-BOARD", chilled: false }, { name: "8in cake board 5 pcs", quantity: 1, posKey: "TIN-BOARD", chilled: false }],
  delivery: null, packedAt: null, riderBooked: false, riderHeld: false, riderLink: null, tracking: null,
  collect: 62.3, collectDelivery: 0, contact: { name: "Aisyah", phone: "60123456789", postcode: null, address: null }, putBack: false,
};
const door: StaffOrder = {
  ...base, orderNumber: "SV-1045", kind: "door", status: "awaiting_payment_at_door", setAsideAt: null, setAsideBy: null, needsCall: true, callReason: "first_order",
  slot: { date: "2026-12-07", starts: "16:00", ends: "18:00" }, zone: "PJ", collect: 46.4, collectDelivery: 8,
  contact: { name: "Mei Ling", phone: "60162221188", postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya" },
};
/** Every state a Staff screen can show: waiting, set aside, short, lapsed, the run, paid, not home. */
const ORDERS: StaffOrder[] = [
  base,
  { ...base, orderNumber: "SV-1042", setAsideAt: null, setAsideBy: null, shortNote: "8in round tin" },
  { ...base, orderNumber: "SV-1043", status: "cancelled", reason: "no_show", contact: null, putBack: true },
  door,
  { ...door, orderNumber: "SV-1046", needsCall: false, callReason: null, setAsideAt: NOW },
  { ...door, orderNumber: "SV-1047", status: "on_run", calledAt: NOW, outAt: NOW },
  { ...door, orderNumber: "SV-1048", status: "handed_over", tender: "duitnow_at_door", paidAt: NOW, contact: null },
  { ...door, orderNumber: "SV-1049", status: "handed_over", tender: "cash", paidAt: NOW, contact: null },
  { ...door, orderNumber: "SV-1050", status: "not_home", reason: "not_home", contact: null, putBack: true },
];
/** Paid online (ticket 12): nothing to collect, so no amount at all; to pack, packed, a courier, refunded. */
const paid: StaffOrder = {
  ...base, orderNumber: "SV-1051", kind: "delivery", status: "paid", tender: "online", paidAt: NOW, collect: 0, collectDelivery: 0, setAsideAt: null,
  lines: [{ name: "8in cake board 5 pcs", quantity: 1, posKey: null, chilled: false }, { name: "Butter 250 g", quantity: 2, posKey: null, chilled: true }],
  delivery: { kind: "lalamove", carrier: "Lalamove", service: "MOTORCYCLE", price: 14.4, chilled: true, arrives: { kind: "today", at: "2026-12-07T07:00:00.000Z" } },
  contact: { name: "Mei Ling", phone: "60162221188", postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya" },
};
const PAID: StaffOrder[] = [
  paid,
  { ...paid, orderNumber: "SV-1052", status: "packed", packedAt: NOW, riderBooked: true, rungUpAt: NOW },
  { ...paid, orderNumber: "SV-1053", status: "packed", packedAt: NOW, riderHeld: true },
  { ...paid, orderNumber: "SV-1054", status: "packed", packedAt: NOW, delivery: { kind: "courier", carrier: "J&T Express", service: "J&T Express", price: 7, chilled: false, arrives: { kind: "days", min: 2, max: 3 } } },
  { ...paid, orderNumber: "SV-1055", status: "refunded", packedAt: NOW, contact: null, putBack: true },
];

/** Every Staff "Online" screen with these orders, in one language. */
function screens(locale: "en" | "zh" | "ms"): Record<string, string> {
  const out: Record<string, string> = {
    list: renderToStaticMarkup(createElement(OnlineList, { locale, orders: [...ORDERS, ...PAID], now: NOW })),
    run: renderToStaticMarkup(createElement(DeliveryRun, { locale, orders: ORDERS, now: NOW, act })),
  };
  for (const order of ORDERS) {
    out[`order ${order.orderNumber}`] = renderToStaticMarkup(createElement(order.kind === "pickup" ? PickupOrder : DoorOrder, { locale, order, now: NOW, act }));
  }
  for (const order of PAID) out[`order ${order.orderNumber}`] = renderToStaticMarkup(createElement(PaidOrder, { locale, order, act }));
  return out;
}

const COLLECT = /<span class="collect" data-collect="">[^<]*<\/span>/g;

describe("money on Staff screens", () => {
  it.each(["en", "zh", "ms"] as const)("%s: RM appears only inside the amount to collect", (locale) => {
    let collects = 0;
    for (const [name, html] of Object.entries(screens(locale))) {
      const marked = html.match(COLLECT) ?? [];
      collects += marked.length;
      for (const m of marked) expect(m, name).toMatch(/RM \d+\.\d{2}/);
      const rest = html.replace(COLLECT, "");
      expect(rest, name).not.toMatch(/RM/);
      expect(rest, name).not.toMatch(/\d+\.\d{2}/); // no bare amount either
      expect(rest.toLowerCase(), name).not.toMatch(/cost|revenue|margin|profit|supplier price|unit price/);
    }
    // The amount is really there (the check above is not passing on empty screens): each order to collect from.
    expect(collects).toBeGreaterThanOrEqual(8);
  });

  it("shows the amount to collect with its delivery part, the pickup code and the POS key", () => {
    const html = screens("en");
    expect(html["order SV-1041"]).toContain('<span class="collect" data-collect="">Collect RM 62.30 at the counter</span>');
    expect(html["order SV-1041"]).toContain("Ask for the pickup code: 4831");
    expect(html["order SV-1041"]).toContain("POS key TIN-BOARD");
    expect(html.run).toContain('<span class="collect" data-collect="">Collect RM 46.40 (RM 8.00 of it is delivery)</span>');
    // A customer's phone and address only on orders that are still open.
    expect(html.run).toContain("Mei Ling");
    expect(html["order SV-1050"]).not.toContain("Mei Ling");
  });

  it("an order paid online shows what to pack, chilled last with the insulated bag, the ring-up as Online, and no amount", () => {
    const html = screens("en");
    expect(html.list).toContain("SV-1051 · 3 items");
    expect(html.list).toContain("Lalamove motorcycle · book the rider when packed");
    expect(html.list).toContain("Pack this order");
    const pack = html["order SV-1051"]!;
    expect(pack.indexOf("8in cake board 5 pcs")).toBeLessThan(pack.indexOf("Butter 250 g"));
    expect(pack).toContain("From the chiller, last");
    expect(pack).toContain("Insulated bag + ice pack");
    expect(pack).toContain("Rung up in the POS as “Online”");
    expect(pack).toContain("Packed · book rider");
    expect(html["order SV-1052"]).toContain("Rider booked ✓");
    expect(html["order SV-1053"]).toContain("the Owner decides before it is booked");
    expect(html["order SV-1054"]).toContain("Copy address");
    expect(html["order SV-1054"]).toContain("Handed to the courier");
    expect(html["order SV-1055"]).toContain("Back on the shelf");
    for (const n of ["SV-1051", "SV-1052", "SV-1053", "SV-1054", "SV-1055"]) expect(html[`order ${n}`]).not.toContain("data-collect");
  });

  it("no other Staff screen's source writes an amount of money", () => {
    const ROOT = join(import.meta.dirname, "..", "..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.test\.ts$/.test(name)) files.push(path);
      }
    };
    for (const dir of ["app/staff", "ui/staff", "ui/receive"]) walk(join(ROOT, dir));
    files.push(join(ROOT, "ui/throw-away.tsx"), join(ROOT, "ui/idle-switch.tsx"));
    const offenders = files.filter((file) => {
      const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      // The one place: the Collect element in ui/staff/online.tsx (its rm(...) calls sit inside data-collect).
      if (file.endsWith(join("ui", "staff", "online.tsx"))) return (source.match(/\brm\(/g) ?? []).length !== 2 || /"[^"]*\bRM\b[^"]*"/.test(source);
      return /\brm\(|rmWhole\(|"[^"]*\bRM [^"]*"|owner\/format|unitPrice|sellingPrice|\brevenue\b/.test(source);
    });
    expect(offenders.map((f) => f.slice(ROOT.length + 1))).toEqual([]);
  });
});
