/**
 * Sample data and the shop's own data never mix (ticket real-shop/18, grilling-log Q53). The team proves
 * Stockvia on a generated sample shop whose every name starts with `SMP-` (ticket 17); the Owner then
 * connects the shop's own data alone, and the sample data is removed in one confirmed step before the
 * first real import is saved.
 *
 * - `sampleDataFor(session)`: is sample data there (`present`), what the switch would remove (`preview`,
 *   writes nothing), and the switch itself (`remove`, Owner only: migration 0029's `remove_sample_data`).
 * - `refuseMixing(session, names)`: the guard every import calls before it writes. A file of the shop's own
 *   is refused while sample data is there; a sample file is refused once the shop has its own data; a file
 *   with both is refused.
 */
import type { Session } from "../db/index.js";

export const SAMPLE_PREFIX = "SMP-";
/** A sample shop's name (product, Supplier, item, receipt): it starts with SMP-. */
export const isSampleName = (name: string) => name.trim().toUpperCase().startsWith(SAMPLE_PREFIX);

/** What the switch removes. `rows`: every row in every table, these and the rest (orders' lines, stock movements…). */
export interface SampleCounts {
  products: number;
  receipts: number;
  lines: number;
  suppliers: number;
  /** Managed stock items. */
  items: number;
  /** Supplier prices, quotes and prices read from chats. */
  prices: number;
  orders: number;
  /** The agent's log lines about sample rows. */
  events: number;
  rows: number;
}

export interface SampleData {
  present(): Promise<boolean>;
  /** Every sample name (products, Suppliers, items), each with its SMP- prefix: the screens show them without it. */
  names(): Promise<string[]>;
  /** The switch's counts, from the switch itself rolled back: exactly what `remove` removes now. */
  preview(): Promise<SampleCounts>;
  remove(): Promise<SampleCounts>;
}

const ROLLBACK = Symbol("preview: roll back");

function counted(byTable: Record<string, number>): SampleCounts {
  const n = (...tables: string[]) => tables.reduce((s, t) => s + Number(byTable[t] ?? 0), 0);
  return {
    products: n("products"),
    receipts: n("sales_receipts"),
    lines: n("sales_lines"),
    suppliers: n("suppliers"),
    items: n("ingredients"),
    prices: n("supplier_prices", "supplier_quotes", "price_history"),
    orders: n("purchase_orders"),
    events: n("agent_events"),
    rows: Object.values(byTable).reduce((s, v) => s + Number(v), 0),
  };
}

const PRESENT = `select exists (select 1 from products where name like 'SMP-%')
                    or exists (select 1 from suppliers where name like 'SMP-%')
                    or exists (select 1 from ingredients where name like 'SMP-%') as present`;
const NAMES = `select name from products where name like 'SMP-%'
               union select name from suppliers where name like 'SMP-%'
               union select name from ingredients where name like 'SMP-%'`;
const OWN = `select exists (select 1 from products where name not like 'SMP-%')
                 or exists (select 1 from suppliers where name not like 'SMP-%')
                 or exists (select 1 from ingredients where name not like 'SMP-%') as present`;

export function sampleDataFor(session: Session): SampleData {
  const owner = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner switches from the sample data");
  };
  const run = async (tx: Session) => counted((await tx.query<{ counts: Record<string, number> }>(`select remove_sample_data() as counts`))[0]!.counts);
  return {
    async present() {
      return Boolean((await session.query<{ present: boolean }>(PRESENT))[0]?.present);
    },
    async names() {
      return (await session.query<{ name: string }>(NAMES)).map((r) => r.name);
    },
    async preview() {
      owner();
      let counts: SampleCounts | null = null;
      await session.transaction(async (tx) => {
        counts = await run(tx);
        throw ROLLBACK;
      }).catch((e: unknown) => {
        if (e !== ROLLBACK) throw e;
      });
      return counts!;
    },
    async remove() {
      owner();
      return session.transaction(run);
    },
  };
}

/**
 * Refuses an import that would mix sample and real data (call it inside the import's transaction, before it
 * writes). `names`: the product (or Supplier, item) names the import brings in.
 */
export async function refuseMixing(session: Session, names: string[]): Promise<void> {
  const sample = names.some(isSampleName);
  const own = names.some((n) => !isSampleName(n));
  if (sample && own) throw new Error("This file mixes sample rows (names starting with SMP-) with your own. Take the SMP- rows out of it.");
  if (own && (await session.query<{ present: boolean }>(PRESENT))[0]?.present) {
    throw new Error("Your shop still shows the sample data. Switch to your own data first (Manage › Setup › Connect your shop's data): sample and real data are never mixed.");
  }
  if (sample && (await session.query<{ present: boolean }>(OWN))[0]?.present) {
    throw new Error("This is sample data and the shop already has its own data: sample data is never mixed with a shop's own.");
  }
}
