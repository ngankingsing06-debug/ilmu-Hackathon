// Guard: every string the Owner's purchasing screens show is in the
// dictionary in Simplified Chinese and Bahasa Melayu, so a new English-only string fails here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { explain, isTranslated, translate } from "./locale";

const ROOT = join(import.meta.dirname, "..");
const FILES = [
  "ui/owner/buy-form.tsx",
  // Manual purchases (user 2026-12-08): the form, the review, the drafts on Buy stock and the order's details.
  "ui/owner/manual-purchase-form.tsx",
  "ui/owner/manual-purchase-actions.tsx",
  "ui/owner/manual-purchase-words.ts",
  "app/owner/buy/manual/actions.ts",
  "app/owner/buy/manual/new/page.tsx",
  "app/owner/buy/manual/[id]/page.tsx",
  "app/owner/buy/manual/[id]/review/page.tsx",
  "packages/manual-purchase/lib/purchases.ts",
  // The ILMU agent: recipes, the cursor and the run card (grilling-log Q60, Q61).
  "ui/owner/ilmu-assistant.tsx",
  "ui/owner/ilmu-recipes.ts",
  "ui/owner/ilmu-cursor.tsx",
  "app/owner/ilmu-actions.ts",
  "ui/owner/evening-steps.tsx",
  "ui/owner/messages-flow.tsx",
  "ui/owner/limits-panel.tsx",
  "ui/owner/connections.tsx",
  "app/owner/quotes/limits/page.tsx",
  // Signing in to the real shop (ticket real-shop/02).
  "app/sign-in/[role]/page.tsx",
  "app/enrol/[token]/page.tsx",
  "app/owner/staff/page.tsx",
  "app/owner/staff/phone/[who]/page.tsx",
  "ui/shop-sign-in.tsx",
  "ui/owner/staff-access.tsx",
  // The shift report on the Owner's home page (ticket real-shop/04).
  "ui/owner/shift-report.tsx",
  // Suppliers on Telegram (ticket real-shop/05).
  "ui/owner/suppliers.tsx",
  "ui/owner/supplier-actions.tsx",
  "app/owner/suppliers/page.tsx",
  "app/owner/suppliers/[supplier]/page.tsx",
  // The season banner and the sales cut-off on the Buy list (ticket real-shop/08).
  "ui/owner/season-banner.tsx",
  // The agent negotiates and the Owner says Yes (ticket real-shop/06).
  "ui/owner/ready-actions.tsx",
  "ui/owner/ready-to-order.tsx",
  "app/owner/ready/page.tsx",
  "app/owner/ready/actions.ts",
  "app/owner/buy/page.tsx",
  // Transport, booking-in and payment after the Owner's Yes (ticket real-shop/07).
  "app/owner/orders/page.tsx",
  "app/owner/orders/[order]/page.tsx",
  "app/owner/orders/[order]/actions.ts",
  // Setup and imports, the upload-only page (ticket real-shop/09).
  "ui/upload-sales.tsx",
  "app/upload/page.tsx",
  "ui/owner/setup-tools.tsx",
  "ui/owner/import-lines.tsx",
  "app/owner/setup/page.tsx",
  "app/owner/setup/chat/page.tsx",
  "app/owner/setup/actions.ts",
  // Connect your shop's data (ticket real-shop/18).
  "ui/owner/connect-sales.tsx",
  "ui/owner/connect-switch.tsx",
  "ui/top-bar.tsx",
  "app/owner/setup/connect/page.tsx",
  "app/owner/setup/connect/sales/page.tsx",
  "app/owner/setup/connect/items/page.tsx",
  "app/owner/setup/connect/switch/page.tsx",
  // Pairs bought together and "New set found" (ticket real-shop/10).
  "ui/owner/pairs.tsx",
  "ui/owner/pair-table.tsx",
  "app/owner/sets/page.tsx",
  // Phone alerts and the morning line (ticket real-shop/13).
  "ui/push-alerts.tsx",
  "ui/owner/morning-line.tsx",
  // The customer shop, the Staff Online tab and the Owner's shop settings (ticket real-shop/11).
  "ui/shop/chrome.tsx",
  "ui/shop/checkout.tsx",
  "ui/shop/my-order.tsx",
  // Q56: the customer's order alerts (review r1).
  "ui/shop/order-alerts.tsx",
  "ui/shop/format.ts",
  "ui/staff/online.tsx",
  "ui/owner/online-cards.tsx",
  "app/shop/page.tsx",
  "app/shop/p/[id]/page.tsx",
  "app/shop/cart/page.tsx",
  "app/shop/order/page.tsx",
  "app/staff/online/page.tsx",
  "app/staff/online/[order]/page.tsx",
  "app/staff/online/run/page.tsx",
  "app/owner/shop/page.tsx",
  // Online payment and delivery options (ticket real-shop/12).
  "ui/shop/delivery-options.tsx",
  "ui/shop/my-order-online.tsx",
  "ui/owner/online-payments.tsx",
  "app/owner/workspace/page.tsx",
  // Festival stock, "CNY: what to stock" (ticket real-shop/16).
  "ui/owner/festival-cards.tsx",
  "app/owner/buy/festival/[festival]/page.tsx",
  // Festival calendar and Festival Kits (ticket real-shop/15).
  "app/owner/kits/page.tsx",
  "app/owner/kits/[id]/card/page.tsx",
  "ui/owner/festival-card.tsx",
  "app/shop/kit/[id]/page.tsx",
  "app/shop/kit/[id]/kit-picker.tsx",
  // The customer app rebuilt to pic/v3-customer (grilling-log Q55).
  "app/shop/browse/page.tsx",
  "app/shop/recipes/page.tsx",
  "app/shop/checkout/page.tsx",
  "app/shop/terms/page.tsx",
  "app/shop/privacy/page.tsx",
  "ui/shop/rows.tsx",
  "ui/shop/add-quantity.tsx",
  // The Reports sales trend (result/prototypes/reports-trend, 2026-12-07).
  "ui/owner/report-trend.tsx",
  "ui/owner/sales-trend-model.ts",
  // Connect the shop's POS (pic/stockvia-shop-8-pos-connect.png; computer: 8b).
  "ui/owner/pos-connect.tsx",
  "app/owner/setup/connect/pos/page.tsx",
  "app/owner/setup/connect/pos/actions.ts",
  "ui/alert-copy.ts",
  // The month's buy plan (result/demand-forecast/README.md §9).
  "app/owner/buy/month/page.tsx",
  "app/owner/buy/page.tsx",
  // Less waste (ticket real-shop/20, pic/stockvia-shop-9-trust-and-waste.png 48–52).
  "ui/owner/less-waste.tsx",
  "ui/staff/waste-tasks.tsx",
  "app/owner/waste/page.tsx",
  "app/owner/waste/donate/[product]/[date]/page.tsx",
  "app/owner/waste/batch/[product]/[date]/page.tsx",
  "app/owner/waste/month/page.tsx",
  // The trust ladder (ticket real-shop/19, pic/stockvia-shop-9-trust-and-waste.png 44–47 and 53).
  "ui/owner/trust-ladder.tsx",
  "ui/owner/trust-actions.tsx",
  "app/owner/suppliers/trust-actions.ts",
  "app/owner/suppliers/[supplier]/allow/page.tsx",
  "app/owner/orders/[order]/check/page.tsx",
  "app/owner/page.tsx",
];

/** The English texts a file passes to t(…) / translate(locale, …), its TITLES map and PageHeader props. */
export function shownStrings(source: string): string[] {
  const found = new Set<string>();
  const literal = /"([^"]*)"/g;
  for (const call of source.matchAll(/\bt\(\s*|\btranslate\(locale,\s*/g)) {
    let depth = 0;
    let end = call.index! + call[0].length;
    for (; end < source.length; end++) {
      const c = source[end]!;
      if (c === '"') { end = source.indexOf('"', end + 1); continue; }
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) { if (depth === 0) break; depth--; }
      else if (c === "," && depth === 0) break;
    }
    const arg = source.slice(call.index! + call[0].length, end);
    for (const m of arg.matchAll(literal)) {
      if (/[!=]==\s*$/.test(arg.slice(0, m.index))) continue;
      found.add(m[1]!);
    }
  }
  // Labels a form component translates itself (ActForm's label and busy words, ticket real-shop/06).
  for (const m of source.matchAll(/(?<![-\w])(?:label|busy)="([^"]+)"/g)) found.add(m[1]!);
  // What a Server Action answers for the screen to translate: `done: "…"`, `text: "…"` (one line each).
  for (const line of (/^"use server";/.test(source) ? source.split("\n") : []).filter((l) => /\b(?:done|text):\s/.test(l))) {
    for (const m of line.matchAll(literal)) if (!/[!=]==\s*$/.test(line.slice(0, m.index))) found.add(m[1]!);
  }
  const titles = /const (?:TITLES|HOLD_WORDS)[^{]*\{([\s\S]*?)\};/.exec(source);
  // Word maps a screen translates by key (ticket real-shop/18: `const ASK_WORDS = {…}`), every one of them.
  for (const words of source.matchAll(/const [A-Z_]+_WORDS[^{]*\{([\s\S]*?)\}(?: as const)?;/g)) for (const m of words[1]!.matchAll(/:\s*"([^"]+)"/g)) found.add(m[1]!);
  if (titles) for (const m of titles[1]!.matchAll(/:\s*"([^"]+)"/g)) found.add(m[1]!);
  for (const m of source.matchAll(/\b(?:title|subtitle)="([^"]+)"/g)) found.add(m[1]!);
  for (const m of source.matchAll(/const steps = \[([^\]]+)\]/g)) for (const s of m[1]!.matchAll(literal)) found.add(s[1]!);
  return [...found].filter((s) => /[A-Za-z]/.test(s));
}

describe("the Quotes screens' strings are translated", () => {
  it("finds the strings a screen shows", () => {
    expect(shownStrings(`t("Room to negotiate.") + t(a === "reply" ? "reply" : "price list", { x: "y" })`)).toEqual(["Room to negotiate.", "reply", "price list"]);
  });

  it.each(FILES)("%s", (file) => {
    const missing = shownStrings(readFileSync(join(ROOT, file), "utf8")).filter((s) => !isTranslated(s));
    expect(missing).toEqual([]);
  });

  it("keeps the placeholders of each translation", () => {
    for (const file of FILES) {
      for (const s of shownStrings(readFileSync(join(ROOT, file), "utf8")).filter(isTranslated)) {
        const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect([file, s, names(translate("zh", s))]).toEqual([file, s, names(s)]);
        expect([file, s, names(translate("ms", s))]).toEqual([file, s, names(s)]);
      }
    }
  });
});

describe("a retail shop's replenishment reasons are explained in zh and ms (review r4 nit)", () => {
  it.each([
    "Ran out early on 3 of the last 4 Tuesdays: the usual 48 on the shelf goes up 20% to 58.",
    "Demand 72 is above the usual 48 on the shelf, but it ran out early on only 2 of the last 4 Tuesdays: kept at 48.",
    "Demand 40 is below the usual 48 on the shelf: lowered to 40.",
  ])("%s", (sentence) => {
    for (const locale of ["zh", "ms"] as const) {
      const out = explain(locale, sentence);
      expect(out).not.toBe(sentence);
      expect(out).toContain("48");
    }
  });
});

describe("whole-order answers handed to the Owner are explained in zh and ms (review r4, B3)", () => {
  it.each([
    "RM 314.80 is not less than the order's RM 314.80",
    "RM 30.00 is 90% less than the order: check the reply",
    "RM 305.00 is over your limit of RM 300.00 for one order",
    "No answer from Penang Baking Supply is waiting for you",
  ])("%s", (reason) => {
    for (const locale of ["zh", "ms"] as const) expect(explain(locale, reason)).not.toBe(reason);
  });
});

describe("counts carry thousands separators in every language (review r2 nit)", () => {
  it("a whole number of 1,000 or more is grouped", () => {
    expect(translate("en", "{lines} lines · {receipts} receipts", { lines: 33657, receipts: 4210 })).toBe("33,657 lines · 4,210 receipts");
    expect(translate("zh", "{lines} lines", { lines: 33657 })).toBe("33,657 行");
    expect(translate("ms", "{lines} lines", { lines: 33657 })).toBe("33,657 baris");
    expect(translate("en", "{count} lines", { count: 999 })).toBe("999 lines");
  });

  it("never an id, a code, a year or an order number", () => {
    expect(translate("en", "message {id}", { id: 1234 })).toBe("message 1234");
    expect(translate("en", "{year} {order} {number} {code} {postcode}", { year: 2027, order: 1041, number: 1042, code: 4821, postcode: 46400 })).toBe("2027 1041 1042 4821 46400");
  });

  it("leaves text and decimals as they were given", () => {
    expect(translate("en", "{amount} · {kg}", { amount: "RM 4,727.60", kg: 1234.5 })).toBe("RM 4,727.60 · 1234.5");
  });
});
