/**
 * The shop's reply reader while ILMU_API_KEY is not set (build review round 1, gap 5): the deterministic chat
 * reader of the setup backfill (ticket 09), used on one live reply. Every price is mapped through the
 * Supplier's `supplier_items`; a reply it cannot map gives no price for that item, so the loop holds it for
 * the Owner with the reason, as before. No model is called; the words each price came from are kept.
 */
import type { Session } from "../db/index.js";
import type { QuoteReader, QuoteReading } from "../quote-reader/index.js";
import { readPrices, validUntilIn, type ItemForReading } from "./lib/reader.js";

const SHOP = "shop";

export function chatQuoteReader(session: Session): QuoteReader {
  async function itemsOf(supplier: string) {
    return (await session.query<{ id: number; ingredientId: number; ingredient: string; unit: ItemForReading["unit"]; names: string[]; unitsPerPack: string }>(
      `select si.id, si.ingredient_id as "ingredientId", i.name as ingredient, i.unit, si.names, si.units_per_pack::text as "unitsPerPack"
       from supplier_items si join suppliers s on s.id = si.supplier_id join ingredients i on i.id = si.ingredient_id
       where s.name = $1 order by si.id`,
      [supplier],
    )).map((r) => ({ supplierItemId: Number(r.id), ingredientId: Number(r.ingredientId), ingredient: r.ingredient, unit: r.unit, names: r.names, unitsPerPack: Number(r.unitsPerPack) }));
  }

  return {
    async read(text, context) {
      if (!text.trim()) return { ok: false, reason: "The reply is empty" };
      const items = await itemsOf(context.supplier);
      const mine = items.filter((i) => i.ingredient === context.item);
      if (!mine.length) return { ok: false, reason: `No name ${context.supplier} uses for ${context.item} is on record: type the price from their reply` };
      const at = `${context.today}T12:00:00+08:00`;
      const readings = readPrices([{ at, sender: context.supplier, text, line: null, messageId: null }], SHOP, items)
        .filter((r) => r.item && mine.some((m) => m.supplierItemId === r.item!.supplierItemId));
      // A pack of one is the unit: "whipping cream 1L RM21.00" is RM 21.00 each when they sell it singly.
      const priced = readings.map((r) => (r.status === "held" && r.item?.unitsPerPack === 1 && r.per === "pack" && r.holdReason === "The pack is not stated"
        ? { ...r, status: "kept" as const, unitPrice: r.statedPrice, unitsPerPack: 1 }
        : r)).filter((r) => r.status === "kept" && r.unitPrice !== null);
      if (priced.length !== 1) {
        const held = readings.find((r) => r.status === "held");
        return {
          ok: false,
          reason: priced.length > 1 ? `Their reply gives ${priced.length} prices for ${context.item}: type the right one`
            : held?.holdReason ? `Stockvia's reader is unsure (${held.holdReason}): type the price from their reply`
            : `Their reply gives no price Stockvia's reader can match to ${context.item}: type it from their reply`,
        };
      }
      const r = priced[0]!;
      const words = /rm\s?\d/i.test(r.words) ? r.words : text;
      const reading: QuoteReading = {
        unitPrice: Math.round(r.unitPrice! * 100) / 100,
        quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null,
        arrivesOn: null,
        validUntil: r.validUntil ?? validUntilIn(text, context.today),
        evidence: { unitPrice: words.slice(0, 500) },
        missing: ["arrivesOn"],
      };
      return { ok: true, reading };
    },
    async readScreenshot() {
      return { ok: false, reason: "Reading screenshots needs ILMU_API_KEY: paste the text instead" };
    },
  };
}
