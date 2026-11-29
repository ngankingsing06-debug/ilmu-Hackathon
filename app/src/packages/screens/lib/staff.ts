import type { Bakery } from "../../day/index.js";
import type { Actor } from "../../db/index.js";
import { staffReceiving, type ReceivingContext } from "./receiving.js";
import { BAKE_CHANGE_REASONS, WASTE_REASONS, wasteReasonsFor, type StaffScreens } from "./types.js";

const USE_FIRST_DAYS = 3;

/**
 * What Staff screens remember beyond the database. Backend gap (handoff 2): Staff may not read stock,
 * and nothing gives them back the `shortOf` of a confirmed day, so the answer `confirm` gave is kept
 * here (bake date → names). Thrown away with the data on reset; the sandbox log replays the confirm.
 */
export interface StaffMemory {
  shortOf: Map<string, string[]>;
  /**
   * `${staff name}|${day}` → the lots that person threw away that day and why (review r6 nit 2). The
   * Waste itself is in the database; Staff may not read it back (Q27), so the row's "Thrown away" lives here.
   */
  thrown: Map<string, { ingredient: string; expiryDate: string; reason: string }[]>;
}

export const newStaffMemory = (): StaffMemory => ({ shortOf: new Map(), thrown: new Map() });

export function staffScreens(
  bakery: Bakery,
  actor: Actor,
  context: { today: string; now: () => string; bakeryName: string; ingredientId: (name: string) => number | undefined; units: Record<string, string>; receiving: ReceivingContext; memory: StaffMemory },
): StaffScreens {
  const { today, now, bakeryName, ingredientId, units, memory } = context;
  const plan = () => bakery.bakePlan(actor).get(today);
  const thrownKey = `${actor.name}|${today}`;

  return {
    receiving: staffReceiving(bakery, actor, context.receiving),

    async home() {
      const items = await plan();
      // Staff-safe: one row per ingredient and expiry date, never a quantity (Q27, handoff 1).
      const useFirst = await bakery.stock(actor).expiringSoon({ today, withinDays: USE_FIRST_DAYS });
      return {
        bakeryName,
        staffName: actor.name,
        today,
        bakePlan: {
          products: items.length,
          // Once confirmed, what was really baked (the Bake Plan screen shows the same number).
          total: items.reduce((sum, i) => sum + (i.confirmed ? (i.actual ?? i.planned) : i.planned), 0),
          confirmed: items.length > 0 && items.every((i) => i.confirmed),
        },
        useFirst: useFirst.map(({ ingredient, unit, expiryDate, daysLeft }) => ({ ingredient, unit: units[ingredient] ?? unit, expiryDate, daysLeft })),
        thrownToday: [...(memory.thrown.get(thrownKey) ?? [])],
      };
    },

    async bakePlan() {
      const items = await plan();
      const confirmed = items.length > 0 && items.every((i) => i.confirmed);
      return {
        date: today,
        confirmed,
        items: items.map(({ product, planned, actual }) => ({ product, planned, actual })),
        // What confirm answered (StaffMemory): Staff may not read stock, before or after (Q27).
        shortOf: confirmed ? [...(memory.shortOf.get(today) ?? [])].sort() : [],
      };
    },

    async confirmBakePlan(changes) {
      const known = new Set((await plan()).map((i) => i.product));
      const actuals: Record<string, number> = {};
      const reasons: Record<string, string> = {};
      for (const [product, change] of Object.entries(changes ?? {})) {
        const { actual, reason } = (change ?? {}) as { actual?: unknown; reason?: unknown };
        if (!known.has(product)) throw new Error(`${product} is not on today's Bake Plan`);
        if (typeof actual !== "number" || !Number.isInteger(actual) || actual < 0) throw new Error(`${product}: the baked number must be a whole number, 0 or more`);
        if (typeof reason !== "string" || !(BAKE_CHANGE_REASONS as readonly string[]).includes(reason)) throw new Error(`${product}: pick a reason for the change`);
        actuals[product] = actual;
        reasons[product] = reason;
      }
      const result = await bakery.bakePlan(actor).confirm(today, { at: now(), changes: actuals, reasons });
      memory.shortOf.set(today, result.shortOf);
      return result;
    },

    async throwAway({ ingredient, quantity, reason, expiryDate }) {
      const id = ingredientId(ingredient);
      if (id === undefined) throw new Error(`Unknown ingredient: ${ingredient}`);
      // 0.01 is the least anyone weighs; less is a typo or a forged request.
      if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity < 0.01) throw new Error("Throw away at least a little");
      if (units[ingredient] === "pcs" && !Number.isInteger(quantity)) throw new Error(`${ingredient} are thrown away whole`);
      if (Math.abs(quantity * 100 - Math.round(quantity * 100)) > 1e-6) throw new Error("Weigh it to 0.01 at most");
      if (typeof reason !== "string" || !(WASTE_REASONS as readonly string[]).includes(reason)) throw new Error("Pick a reason for throwing it away");
      // The lot from the use-first row (handoff 3). The Throw away button always sends it; a call
      // without one (older beacons, scripts) lets the database take it from lots expired that day.
      if (expiryDate !== undefined) {
        const lots = await bakery.stock(actor).expiringSoon({ today, withinDays: USE_FIRST_DAYS });
        if (!lots.some((l) => l.ingredient === ingredient && l.expiryDate === expiryDate)) throw new Error("Pick the lot to throw away from the use-first list");
        if (!wasteReasonsFor(expiryDate, today).includes(reason)) throw new Error(`This lot has not expired yet: pick ${wasteReasonsFor(expiryDate, today).join(", ")}`);
      }
      // The database refuses more than what is on hand (record_waste) and says how much there is;
      // Staff get the refusal without the number (Q27).
      const waste = (lot: string | null) => bakery.stock(actor).waste({ ingredientId: id, quantity, at: now(), reason, expiryDate: lot });
      try {
        try {
          await waste(expiryDate ?? null);
        } catch (e) {
          // Backend gap (handoff 3, r5): record_waste only knows lots that came in by Delivery, so a lot
          // from the opening stock count (kind 'adjustment', shown by expiringSoon) is refused by date.
          // That lot is on the use-first list (checked above), so record it without the date.
          if (!(expiryDate && e instanceof Error && /came in/.test(e.message))) throw e;
          await waste(null);
        }
      } catch (e) {
        if (e instanceof Error && /on hand/.test(e.message)) throw new Error("That is more than the shop has on record. Throw away less, or tell the owner.");
        throw e;
      }
      if (expiryDate !== undefined) {
        const rest = (memory.thrown.get(thrownKey) ?? []).filter((t) => !(t.ingredient === ingredient && t.expiryDate === expiryDate));
        memory.thrown.set(thrownKey, [...rest, { ingredient, expiryDate, reason }]);
      }
    },
  };
}
