/**
 * The shop's reply reader (quote reader v2): ILMU and Stockvia's own code reader read the same reply for the
 * same item, both through the Supplier's `supplier_items` (their names, code and pack), and code combines them:
 *   - both read the same price → that price, read by both (stronger);
 *   - they read different prices → held for the Owner with both prices ("disagree");
 *   - one of them has no price → the other's, marked with who read it;
 *   - ILMU is not set, times out or fails → the code reader alone (build review round 1, gap 5).
 * SST in or out is checked by code on every reply that gives a price. The code reader is the deterministic chat
 * reader of the setup backfill (ticket 09); its first reading from a Supplier is held by the loop.
 */
import type { Session } from "../db/index.js";
import { arrivalIn, checkSst, type QuoteReader, type QuoteReading, type ReadingHold, type ReplyContext } from "../quote-reader/index.js";
import { normalise, readPrices, validUntilIn, withSharedNames, type ItemForReading } from "./lib/reader.js";

const SHOP = "shop";

/** One of the Supplier's items as `supplier_items` has it. */
export interface SupplierItemRow extends ItemForReading {
  /** The shop's item (ingredient) name. */
  ingredient: string;
  code: string | null;
  packLabel: string | null;
}

const rm = (n: number) => `RM ${n.toFixed(2)}`;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** "500g" for "SMP-Kakao Mas Cocoa powder 500 g": the size the shop's own item name gives, if any. */
function sizeOf(item: string): string | null {
  const m = /(\d+(?:\.\d+)?)\s*(kg|gm|g|ml|l|litre|liter)(?![a-z])/i.exec(item);
  if (!m) return null;
  const unit = m[2]!.toLowerCase();
  return `${m[1]}${unit === "gm" ? "g" : unit === "litre" || unit === "liter" ? "l" : unit}`;
}

/** The code reader on one reply for one item. */
function readByCode(text: string, context: ReplyContext, items: SupplierItemRow[], mine: SupplierItemRow[]): { ok: true; reading: QuoteReading } | { ok: false; reason: string } {
  const at = `${context.today}T12:00:00+08:00`;
  const readings = readPrices([{ at, sender: context.supplier, text, line: null, messageId: null }], SHOP, items)
    .filter((r) => r.item && mine.some((m) => m.supplierItemId === r.item!.supplierItemId));
  // The item named with the size the shop asked for ("Cocoa powder 500g RM23.60" when the request said "Cocoa
  // powder 500 g: 10 pcs"), with no pack in the words: the price is for one of what was asked, as in the request.
  const size = sizeOf(context.item);
  const said = normalise(text);
  const namedWithSize = size !== null && mine.some((m) => m.names.some((n) => { const name = normalise(n); return name.includes(size) && said.includes(name); }));
  const priced = readings.map((r) => (r.status === "held" && r.per === "pack" && r.holdReason === "The pack is not stated" && (r.item?.unitsPerPack === 1 || namedWithSize)
    // A pack of one is the unit too: "whipping cream 1L RM21.00" is RM 21.00 each when they sell it singly.
    ? { ...r, status: "kept" as const, per: r.item?.unitsPerPack === 1 ? r.per : "unit" as const, unitPrice: r.statedPrice, unitsPerPack: 1 }
    : r)).filter((r) => r.status === "kept" && r.unitPrice !== null);
  const prices = [...new Set(priced.map((r) => Math.round(r.unitPrice! * 100) / 100))];
  // The day it arrives, said anywhere in the message ("hantar Rabu", "星期三送到"); one day only, never a guess.
  const arrival = arrivalIn(text, context.today);
  const empty: QuoteReading = {
    unitPrice: null, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn: arrival?.date ?? null, validUntil: null,
    evidence: arrival ? { arrivesOn: arrival.words.slice(0, 500) } : {}, missing: arrival ? ["unitPrice"] : ["unitPrice", "arrivesOn"], readBy: "code",
  };
  if (prices.length > 1) {
    const words = priced.map((r) => r.words).join(" … ").slice(0, 500);
    return { ok: true, reading: { ...empty, holds: [{ kind: "tiered", reason: `${context.item}: ${prices.length} prices in their reply (${prices.map(rm).join(", ")}): pick the one for your order`, words }] } };
  }
  if (prices.length === 0) {
    const held = readings.find((r) => r.status === "held");
    // A message with only the day ("hantar Isnin 7/12 pagi ok"): a reading with no price, which a held order can use.
    if (!held && arrival) return { ok: true, reading: empty };
    return {
      ok: false,
      reason: held?.holdReason ? `Stockvia's reader is unsure (${held.holdReason}): type the price from their reply`
        : `Their reply gives no price Stockvia's reader can match to ${context.item}: type it from their reply`,
    };
  }
  const r = priced[0]!;
  const words = /rm\s?\d/i.test(r.words) ? r.words : text;
  return {
    ok: true,
    reading: {
      ...empty,
      unitPrice: Math.round(r.unitPrice! * 100) / 100,
      validUntil: r.validUntil ?? validUntilIn(text, context.today),
      evidence: { ...empty.evidence, unitPrice: words.slice(0, 500) },
      missing: arrival ? [] : ["arrivesOn"],
      stated: { price: r.statedPrice, per: r.per, unitsPerPack: r.unitsPerPack },
    },
  };
}

const unionHolds = (...lists: (ReadingHold[] | undefined)[]) => {
  const out: ReadingHold[] = [];
  for (const h of lists.flat()) if (h && !out.some((x) => x.kind === h.kind)) out.push(h);
  return out.length ? out : undefined;
};

/**
 * The combined reader. `model`: the ILMU reader, or null when ILMU_API_KEY is not set. `itemsOf`: the Supplier's
 * `supplier_items` with the shop's item names (from the database in the shop; from the setup sheet in the eval).
 */
export function combinedQuoteReader({ model, itemsOf }: { model: QuoteReader | null; itemsOf: (supplier: string) => Promise<SupplierItemRow[]> }): QuoteReader {
  return {
    async read(reply, context) {
      if (!reply.trim()) return { ok: false, reason: "The reply is empty" };
      const items = await itemsOf(context.supplier);
      // "cocoa powder 1kg RM52.00, 500g RM24.50": both readers read "… 500g" as "cocoa powder 500g" (task 1, live).
      const text = withSharedNames(reply, items);
      const mine = items.filter((i) => i.ingredient === context.item);
      const full: ReplyContext = {
        ...context,
        own: context.own ?? (mine.length ? { names: mine.flatMap((m) => m.names), code: mine[0]!.code, unitsPerPack: mine[0]!.unitsPerPack, packLabel: mine[0]!.packLabel } : undefined),
        others: context.others ?? items.filter((i) => i.ingredient !== context.item).map((i) => i.names),
      };
      const code = mine.length ? readByCode(text, context, items, mine)
        : { ok: false as const, reason: `No name ${context.supplier} uses for ${context.item} is on record: type the price from their reply` };
      const asked = model ? await model.read(text, full) : null;
      const byModel = asked?.ok ? asked.reading : null;
      const byCode = code.ok ? code.reading : null;

      let out: QuoteReading;
      if (byModel && byCode) {
        if (byModel.unitPrice !== null && byCode.unitPrice !== null) {
          out = same(byModel.unitPrice, byCode.unitPrice)
            ? { ...byModel, readBy: "both", holds: unionHolds(byModel.holds, byCode.holds) }
            : {
              // Two prices and no way to tell: none is kept as the form's start; the reason names both.
              ...byModel, unitPrice: null, missing: [...new Set(["unitPrice" as const, ...byModel.missing])],
              holds: unionHolds(byModel.holds, [{
                kind: "disagree", reason: `${context.item}: ILMU read ${rm(byModel.unitPrice)}, Stockvia's own reader ${rm(byCode.unitPrice)}: check their reply`,
                words: byModel.evidence.unitPrice ?? "", values: { model: byModel.unitPrice, code: byCode.unitPrice },
              }]),
            };
        } else if (byModel.unitPrice !== null) {
          out = { ...byModel, holds: unionHolds(byModel.holds, byCode.holds) };
        } else if (byCode.unitPrice !== null) {
          // ILMU read the reply and found no price for this item; the code reader did. The code reader takes any
          // price next to the item's name ("底板 8寸 RM1.00" after "8寸蛋糕盒"), so this is a disagreement too.
          out = {
            ...byModel,
            holds: unionHolds(byModel.holds, byCode.holds, [{
              kind: "disagree", reason: `${context.item}: Stockvia's own reader read ${rm(byCode.unitPrice)}, ILMU found no price for it: check their reply`,
              words: byCode.evidence.unitPrice ?? "", values: { code: byCode.unitPrice },
            }]),
          };
        } else {
          out = { ...byModel, holds: unionHolds(byModel.holds, byCode.holds) };
        }
      } else if (byModel) {
        out = byModel;
        if (!mine.length && byModel.unitPrice !== null) {
          out = { ...byModel, holds: unionHolds(byModel.holds, [{ kind: "pack", reason: `${context.item}: no pack or name from ${context.supplier} is on record, so RM ${byModel.unitPrice.toFixed(2)} may be for a pack: check it`, words: byModel.evidence.unitPrice ?? "" }]) };
        }
      } else if (byCode) {
        out = byCode;
      } else {
        return { ok: false, reason: asked && !asked.ok ? `${asked.reason}. ${code.ok ? "" : code.reason}`.trim() : code.ok ? "" : code.reason };
      }
      // The day: ILMU's, else the one Stockvia's own reader found in the message.
      if (byModel && out.arrivesOn === null && byCode?.arrivesOn) {
        out = { ...out, arrivesOn: byCode.arrivesOn, evidence: { ...out.evidence, arrivesOn: byCode.evidence.arrivesOn ?? "" }, missing: out.missing.filter((f) => f !== "arrivesOn") };
      }
      if (!out.holds) delete out.holds;
      // A tier or an unmatched pack keeps the price it read: the loop offers nothing at it (the hold stops it), and
      // the Owner's form starts from it, so they only change what is wrong (build review r2).
      return { ok: true, reading: checkSst(out, text, context.item) };
    },
    async readScreenshot(dataUri, context) {
      if (!model) return { ok: false, reason: "Reading screenshots needs ILMU_API_KEY: paste the text instead" };
      return model.readScreenshot(dataUri, context);
    },
  };
}

/** The shop's reader: ILMU (`model`, when its key is set) combined with the code reader, over the database's `supplier_items`. */
export function chatQuoteReader(session: Session, model: QuoteReader | null = null): QuoteReader {
  async function itemsOf(supplier: string): Promise<SupplierItemRow[]> {
    return (await session.query<{ id: number; ingredientId: number; ingredient: string; unit: ItemForReading["unit"]; names: string[]; code: string | null; unitsPerPack: string; packLabel: string | null }>(
      `select si.id, si.ingredient_id as "ingredientId", i.name as ingredient, i.unit, si.names, si.code, si.units_per_pack::text as "unitsPerPack", si.pack_label as "packLabel"
       from supplier_items si join suppliers s on s.id = si.supplier_id join ingredients i on i.id = si.ingredient_id
       where s.name = $1 order by si.id`,
      [supplier],
    )).map((r) => ({ supplierItemId: Number(r.id), ingredientId: Number(r.ingredientId), ingredient: r.ingredient, unit: r.unit, names: r.names, code: r.code, unitsPerPack: Number(r.unitsPerPack), packLabel: r.packLabel }));
  }
  return combinedQuoteReader({ model, itemsOf });
}
