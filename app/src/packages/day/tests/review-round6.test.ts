// Findings of the scoring review of 2026-11-29, round 6 (result/reviews/2026-11-29-backend-r6.md).
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { signSession, verifySession } from "../../auth/index.js";
import { OWNER, STAFF } from "../../db/index.js";
import { enrolledTill, smallBakery } from "./helpers.js";

const AT = "2026-12-02T08:00:00+08:00";
const SECRET = "a-test-secret-of-at-least-32-characters!!";

describe("POS exports as shops really write them (I-9)", () => {
  async function shop() {
    const b = await smallBakery();
    await b.db.as(OWNER).query(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8)`);
    return b;
  }

  test("quantities written 1.00, 12-hour times, two-digit years, a separate time column, extra spaces in names", async () => {
    const { bakery } = await shop();
    const csv = `Date,Time,Receipt,Item,Qty,Amount\n02/12/26,3:15 PM,1,Kaya  roll,2.00,5.60\n02/12/2026,09:05 am,2,kaya roll,1.0,2.80\n`;
    const result = await bakery.sales(OWNER).importPosCsv(csv, {
      columns: { sold_at: "Date", time: "Time", receipt_id: "Receipt", product: "Item", quantity: "Qty", line_total: "Amount" },
      dates: "dmy",
    });
    expect([result.receipts, result.lines, result.skipped, result.unknownProducts]).toEqual([2, 2, [], []]);
    const [day] = await bakery.sales(OWNER).history({ from: "2026-12-02", to: "2026-12-02" });
    expect(day!.sales).toEqual([
      { minute: 9 * 60 + 5, quantity: 1 },
      { minute: 15 * 60 + 15, quantity: 2 },
    ]);
  });

  test("1.50 is still not a whole number of rolls", async () => {
    const { bakery } = await shop();
    const r = await bakery.sales(OWNER).importPosCsv("receipt_id,sold_at,product,quantity,unit_price\nR1,2026-12-02T09:00:00+08:00,Kaya roll,1.50,2.80\n");
    expect(r.skipped.length).toBe(1);
  });

  test("a receipt changed in the POS after it was imported is reported, not silently kept as it was", async () => {
    const { bakery } = await shop();
    const head = "receipt_id,sold_at,product,quantity,unit_price\n";
    await bakery.sales(OWNER).importPosCsv(`${head}R1,2026-12-02T09:00:00+08:00,Kaya roll,3,2.80\n`);
    const again = await bakery.sales(OWNER).importPosCsv(`${head}R1,2026-12-02T09:00:00+08:00,Kaya roll,5,2.80\n`);
    expect(again.changedReceipts).toEqual(["R1"]);
    expect((await bakery.sales(OWNER).dayCounts("2026-12-02")).units).toBe(3);
  });
});

describe("Delivery lines (N-8, N-9)", () => {
  async function open() {
    const b = await smallBakery({
      "goods.jpg": {
        overall: "spoiled",
        hidden_or_unclear: "",
        confidence: 0.9,
        items: [{ name: "Eggs", count_visible: 30, count_defective: 6, status: "spoiled", defects: ["cracked"], evidence: "6 cracked" }],
      },
    });
    const r = b.bakery.receiving(STAFF);
    const id = await r.start({ supplierId: b.supplierId, receivedAt: AT });
    return { ...b, r, id };
  }

  test("an expiry date typed again correctly takes back the 'expired on arrival' rejection", async () => {
    const { r, id, ingredientId } = await open();
    const line = await r.addLine(id, { ingredientId: ingredientId.Cream!, deliveredQuantity: 3 });
    await r.setExpiry(line, "2025-12-06"); // the year was misread
    expect((await r.get(id)).lines[0]!.status).toBe("reject_suggested");
    await r.setExpiry(line, "2026-12-06");
    expect((await r.get(id)).lines[0]!.status).toBe("pending");
  });

  test("a line the AI saw as spoiled cannot be removed: it is evidence for the Return", async () => {
    const { r, id, ingredientId } = await open();
    const eggs = await r.addLine(id, { ingredientId: ingredientId.Eggs!, deliveredQuantity: 30 });
    await r.inspectGoods(id, { ref: "goods.jpg" });
    await expect(r.removeLine(eggs)).rejects.toThrow("the AI saw it as spoiled");
  });
});

describe("sessions and sign-in (N-11)", () => {
  async function shop() {
    const b = await smallBakery();
    const o = b.db.as(OWNER);
    const [mei] = await o.query<{ id: number }>(`insert into users (name, role) values ('Mei', 'owner') returning id`);
    const [aina] = await o.query<{ id: number }>(`insert into users (name, role) values ('Aina', 'staff') returning id`);
    await b.bakery.auth.setOwnerLogin(OWNER, { userId: mei!.id, phone: "60123456789", password: "kaya-roll-2026" });
    await b.bakery.auth.setStaffPin(OWNER, { userId: aina!.id, pin: "4821" });
    return { ...b, auth: b.bakery.auth, ainaId: aina!.id, till: await enrolledTill(b.bakery.auth, AT) };
  }

  test("a token from before a PIN change is no longer a session", async () => {
    const { auth, ainaId, till } = await shop();
    const actor = await auth.signInStaff({ userId: ainaId, pin: "4821", at: AT, ...till });
    const token = signSession(actor, { secret: SECRET, at: AT, hours: 12 });
    expect(await auth.currentActor(token, { secret: SECRET, at: AT, device: till.device })).toMatchObject({ role: "staff", name: "Aina" });
    await auth.setStaffPin(OWNER, { userId: ainaId, pin: "1111" });
    expect(await auth.currentActor(token, { secret: SECRET, at: AT, device: till.device })).toBeNull();
    // verifySession alone only checks the signature and the clock.
    expect(verifySession(token, { secret: SECRET, at: AT })).not.toBeNull();
  });

  test("the Owner may type the phone number with +, spaces or dashes", async () => {
    const { auth } = await shop();
    expect(await auth.signInOwner({ phone: "+60 12-345 6789", password: "kaya-roll-2026", at: AT, ip: "203.0.113.1", device: null })).toMatchObject({ role: "owner", name: "Mei" });
  });
});

// UTF-8 text read as Windows-1252 and written back: "→" becomes "\u00e2\u2020\u2019", "§" becomes "\u00c2\u00a7".
// Written with escapes so this file does not match itself.
const MOJIBAKE = new RegExp("\\u00c2[\\u00a0-\\u00bf]|\\u00e2\\u20ac|\\u00e2\\u2020|\\u00c3[\\u0080-\\u00bf]");

describe("source files are clean UTF-8 (N-12)", () => {
  test("no mojibake (text decoded with the wrong code page) in src", () => {
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
    const bad: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) walk(file);
        else if (/\.(ts|tsx|css|sql|md)$/.test(name) && MOJIBAKE.test(readFileSync(file, "utf8"))) bad.push(path.relative(root, file));
      }
    };
    walk(root);
    // A ratchet: files known to be broken when this check was added (owned by the frontend session,
    // which repairs them). The list may only shrink; any other file with mojibake fails at once.
    const KNOWN_BROKEN: string[] = [];
    expect(bad.map((f) => f.split(path.sep).join("/")).filter((f) => !KNOWN_BROKEN.includes(f))).toEqual([]);
  });
});
