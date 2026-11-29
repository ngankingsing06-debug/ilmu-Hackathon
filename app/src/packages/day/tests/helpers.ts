import { openDb, OWNER, STAFF } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

/** A tiny bakery: one Supplier, three ingredients, and a Vision that answers from `photos`. */
export async function smallBakery(photos: Record<string, unknown> = {}) {
  const db = await openDb();
  const o = db.as(OWNER);
  const [supplier] = await o.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours) values ('Ladang Telur', '60123456789', 24) returning id`,
  );
  const ingredients = await o.query<{ id: number; name: string }>(
    `insert into ingredients (name, unit, pack_size) values ('Eggs', 'pcs', 30), ('Strawberries', 'kg', 1), ('Cream', 'l', 1)
     returning id, name`,
  );
  const ingredientId = Object.fromEntries(ingredients.map((i) => [i.name, i.id])) as Record<string, number>;
  const bakery = openBakery({ db, vision: mockVision(photos) });

  /** Receive one ingredient in its own Delivery, fully accepted unless `rejected` is given. */
  async function receive(input: { ingredient: string; quantity: number; at: string; expiry?: string; rejected?: number }) {
    const r = bakery.receiving(STAFF);
    const deliveryId = await r.start({ supplierId: supplier!.id, receivedAt: input.at });
    const lineId = await r.addLine(deliveryId, { ingredientId: ingredientId[input.ingredient]!, deliveredQuantity: input.quantity });
    if (input.expiry) await r.setExpiry(lineId, input.expiry);
    await r.confirmLine(lineId, { rejectedQuantity: input.rejected ?? 0 });
    await r.close(deliveryId);
    return { deliveryId, lineId };
  }

  return { db, bakery, supplierId: supplier!.id, ingredientId, receive };
}
