// A small made-up shop for the customer-shop tests: four items on the page with a known availability,
// opening hours Mon–Sat 09:00–19:00, a delivery area (46000–47999, RM 8.00) and one slot a day (4–6 pm,
// order by 2 pm). The clock is the test's: Mon 7 Dec 2026, 1:12 pm in Malaysia unless moved.
import { openBakery } from "../../day/index.js";
import { OWNER, openDb, type Actor } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { ownerOnlineFor, shopFrontFor, staffOnlineFor, type PlaceOrder } from "../index.js";

export const FARID: Actor = { role: "staff", name: "Farid" };
export const CODE_SECRET = "test-code-secret";
export const MONDAY_LUNCH = "2026-12-07T13:12:00+08:00";

export async function shop(options: { at?: string } = {}) {
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const owner = db.as(OWNER);
  let clock = options.at ?? MONDAY_LUNCH;
  const now = () => clock;
  const add = async (name: string, category: string, price: number) =>
    (await bakery.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: 1, sellingPrice: price, stockStartedOn: "2026-12-01" })).productId;
  const tin = await add("8in round tin", "Tins & moulds", 24.9);
  const board = await add("8in cake board 5 pcs", "Boards & boxes", 6.9);
  const mould = await add("Tart mould 5 cm", "Tins & moulds", 1.6);
  const butter = await add("Butter 250 g", "Butter & dairy", 9.9);
  const online = ownerOnlineFor(owner);
  await online.listManaged();
  await online.saveSettings({ businessName: "Bakeware Corner Sdn Bhd", registrationNumber: "201901000000", address: "12, Jalan SS 2/64, Petaling Jaya", phone: "03-0000 0000", lineLimit: 20, doorCallAbove: 150 });
  await online.setHours([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
  await online.setZones([{ name: "PJ", from: "46000", to: "47999", fee: 8 }]);
  await online.setSlots([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "16:00", ends: "18:00", orderBy: "14:00" })));
  /** The projected stock and one day's forecast per item, as the store computes them from the ledger. */
  const stock = (rows: { productId: number; projected: number; buffer: number }[]) =>
    online.saveAvailability(rows, { basis: "test", today: clock.slice(0, 10), at: clock });
  await stock([
    { productId: tin, projected: 12, buffer: 2 },
    { productId: board, projected: 40, buffer: 4 },
    { productId: mould, projected: 300, buffer: 30 },
    { productId: butter, projected: 30, buffer: 6 },
  ]);
  const front = shopFrontFor(db, { now, codeSecret: CODE_SECRET });
  const staff = staffOnlineFor(db.as(FARID), { now, codeSecret: CODE_SECRET });
  let n = 0;
  /** A pickup order from a fresh phone, device and IP unless given. */
  const pickup = (items: { productId: number; quantity: number }[], who: Partial<Pick<PlaceOrder, "name" | "phone" | "device" | "ip">> = {}) => {
    n += 1;
    return front.place({
      kind: "pickup", cart: { items, sets: [] }, name: who.name ?? "Aisyah",
      phone: who.phone ?? `012-345 ${String(6000 + n)}`, device: who.device ?? `device-${n}`, ip: who.ip ?? `203.0.113.${n}`,
    });
  };
  const door = (items: { productId: number; quantity: number }[], who: Partial<Pick<PlaceOrder, "name" | "phone" | "device" | "ip">> & { postcode?: string; slotDate?: string } = {}) => {
    n += 1;
    return front.place({
      kind: "door", cart: { items, sets: [] }, name: who.name ?? "Mei Ling",
      phone: who.phone ?? `016-222 ${String(1000 + n)}`, device: who.device ?? `device-${n}`, ip: who.ip ?? `203.0.113.${n}`,
      door: { postcode: who.postcode ?? "46400", address: "8, Jalan 17/29, Petaling Jaya", slotDate: who.slotDate ?? clock.slice(0, 10), slotStarts: "16:00" },
    });
  };
  return {
    db, bakery, owner, online, front, staff, now, stock, pickup, door,
    ids: { tin, board, mould, butter },
    at(time: string) {
      clock = time;
    },
  };
}
