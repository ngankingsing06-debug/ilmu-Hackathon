/**
 * Expected Festival Kit demand for ticket real-shop/16 ("plus the expected sales of published Festival Kits").
 * A kit sells in its festival's selling weeks (ticket 16's `SELLING_WEEKS`: CNY 6, Raya 4, …; 8 weeks for a
 * festival without one), so ticket 16's window for the festival sees all of it; the Owner states how many kits
 * they expect when publishing. For a product and a window: for every live kit, expected kits × the product's
 * packs per kit × the share of the kit's selling period inside the window. Owner only: anyone else
 * gets 0 (the stand-in ticket 16 used until this existed).
 */
import type { Session } from "../db/index.js";
import { SELLING_WEEKS } from "../festival-dates/index.js";
import { ALERT_WEEKS, type FestivalKey } from "./calendar.js";

export interface KitDemandWindow {
  /** YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
}

export interface KitDemand {
  /** Selling units of `productId` expected to go out inside published kits during the window. */
  expectedKitDemand(productId: number, window: KitDemandWindow): Promise<number>;
}

const sellingDays = (festival: FestivalKey) => (SELLING_WEEKS[festival] ?? ALERT_WEEKS) * 7;
const dayNumber = (d: string) => Math.round(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000);

export function kitDemandFor(session: Session): KitDemand {
  return {
    async expectedKitDemand(productId, window) {
      if (session.actor.role !== "owner") return 0;
      const rows = await session.query<{ festival: FestivalKey; festival_day: unknown; expected_kits: number; packs: number }>(
        `select k.festival, k.festival_day, k.expected_kits, sum(i.packs)::integer as packs
         from festival_kits k join festival_kit_items i on i.kit_id = k.id
         where k.unpublished_at is null and i.product_id = $1
         group by k.id, k.festival, k.festival_day, k.expected_kits`,
        [productId],
      );
      const from = dayNumber(window.from), to = dayNumber(window.to);
      let units = 0;
      for (const r of rows) {
        const day = r.festival_day instanceof Date ? r.festival_day.toISOString() : String(r.festival_day);
        // Selling period: the festival's selling weeks before day 1 (day 1 itself is not a selling day).
        const span = sellingDays(r.festival);
        const end = dayNumber(day) - 1, start = end - span + 1;
        const overlap = Math.max(0, Math.min(end, to) - Math.max(start, from) + 1);
        units += (Number(r.expected_kits) * Number(r.packs) * overlap) / span;
      }
      return Math.round(units * 100) / 100;
    },
  };
}
