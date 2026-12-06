/**
 * Staff memory and receiving progress kept in Postgres (`staff_memory`, migration 0022) for the real
 * shop, where a request may land on a fresh function instance. The demo keeps the same `StaffMemory`
 * and Delivery map in its process.
 *
 * Documents, each a JSON row with a version:
 * - `own` (one per Staff member): the lots they threw away today, and the waste taps already recorded
 *   (a retried beacon is the same waste, not a second one).
 * - `day:<date>` (the shop's): the day's shelf check and what the Bake Plan confirm answered.
 * - `delivery:<key>` (the shop's): one Delivery's receiving progress; any Staff member may carry on.
 *
 * `save` writes only the documents that changed, each only if its row is still the version that was read
 * (compare-and-set), all in one transaction. Time spent on a Delivery is the one exception: a write that
 * changed nothing but that time is dropped when someone else wrote first (two people looking at the same
 * Delivery is not a conflict).
 */
import { OWNER, type Db, type Session } from "../../db/index.js";
import { decode, encode, MemoryConflict } from "./memory-json.js";
import type { DeliveryMemory } from "./receiving.js";
import { newStaffMemory, type StaffMemory } from "./staff.js";

/** Whose document a row is: '' is the whole shop's. */
const SHOP = "";
const DAY = (day: string) => `day:${day}`;
const DELIVERY = "delivery:";
/** A person's waste taps remembered: enough for every retry of a day's work. */
const MAX_OPERATIONS = 200;

// Every StaffMemory field has a document: a new field no document names stops the build.
const SAVED = { own: ["thrown", "wasteOperations"], day: ["shelfCheck", "shortOf"] } as const satisfies Record<string, readonly (keyof StaffMemory)[]>;
type Unsaved = Exclude<keyof StaffMemory, (typeof SAVED)[keyof typeof SAVED][number]>;
const everyFieldSaved: [Unsaved] extends [never] ? true : { unsavedFields: Unsaved } = true;
void everyFieldSaved;

type Row = { staff_name: string; key: string; doc: string; version: number };
type Known = { doc: string; version: number };

const ownDoc = (memory: StaffMemory, name: string, today: string) =>
  encode({
    day: today,
    thrown: memory.thrown.get(`${name}|${today}`) ?? [],
    operations: [...memory.wasteOperations].map(([id, { fingerprint }]) => [id, fingerprint]).slice(-MAX_OPERATIONS),
  });
const dayDoc = (memory: StaffMemory, today: string) => encode({ shelfCheck: memory.shelfCheck ?? null, shortOf: memory.shortOf.get(today) ?? null });
/** A Delivery's progress without the time spent on it. */
const withoutTime = (doc: string) => {
  const { activeMs: _a, lastAt: _l, ...rest } = JSON.parse(doc) as Record<string, unknown>;
  return JSON.stringify(rest);
};

function fillOwn(memory: StaffMemory, name: string, today: string, doc: string) {
  const stored = decode(doc) as { day?: string; thrown?: { ingredient: string; expiryDate: string; reason: string }[]; operations?: [string, string][] };
  if (stored.day === today && stored.thrown?.length) memory.thrown.set(`${name}|${today}`, stored.thrown);
  for (const [id, fingerprint] of stored.operations ?? []) memory.wasteOperations.set(id, { fingerprint, result: Promise.resolve() });
}
function fillDay(memory: StaffMemory, today: string, doc: string) {
  const stored = decode(doc) as { shelfCheck?: StaffMemory["shelfCheck"] | null; shortOf?: string[] | null };
  if (stored.shelfCheck) memory.shelfCheck = stored.shelfCheck;
  if (stored.shortOf) memory.shortOf.set(today, stored.shortOf);
}

/** Write `changed` rows of `whose` as `session`: compare-and-set on the version each was read at. */
async function write(session: Session, changed: { whose: string; key: string; doc: string; read: Known; soft: boolean }[]): Promise<(number | null)[]> {
  return session.transaction(async (tx) => {
    const written: (number | null)[] = [];
    for (const { whose, key, doc, read, soft } of changed) {
      const [row] = read.version === 0
        ? await tx.query<{ version: number }>(
            `insert into staff_memory (staff_name, key, doc, version, updated_by) values ($1, $2, $3::jsonb, 1, $4) on conflict (staff_name, key) do nothing returning version`,
            [whose, key, doc, session.actor.name],
          )
        : await tx.query<{ version: number }>(
            `update staff_memory set doc = $3::jsonb, version = version + 1, updated_by = $4, updated_at = now() where staff_name = $1 and key = $2 and version = $5 returning version`,
            [whose, key, doc, session.actor.name, read.version],
          );
      if (row) {
        written.push(Number(row.version));
        continue;
      }
      // Someone else wrote first. Writing what they wrote is no conflict; nor is time alone.
      const [now] = await tx.query<{ version: number; same: boolean }>(`select version, doc = $3::jsonb as same from staff_memory where staff_name = $1 and key = $2`, [whose, key, doc]);
      if (now?.same) written.push(Number(now.version));
      else if (soft) written.push(null);
      else throw new MemoryConflict();
    }
    return written;
  });
}

export interface StoredStaffMemory {
  /** What the Staff screens remember (filled from the database). */
  memory: StaffMemory;
  /** Receiving progress of the Deliveries asked for, by Delivery key. */
  deliveries: Map<string, DeliveryMemory>;
  /** Write what changed since `load` (or the last save). Throws MemoryConflict. */
  save(): Promise<void>;
}

/**
 * One Staff member's memory for `today`: their own document, the shop's day, and the progress of the
 * Deliveries in `deliveryKeys` (the ones expected today). Runs as that Staff member's database role.
 * `memory` and `deliveries`: the objects the screens hold, reset and filled in place; `save` writes their changes.
 */
export async function loadStaffMemory(
  db: Db,
  name: string,
  options: { today: string; deliveryKeys: readonly string[]; memory?: StaffMemory; deliveries?: Map<string, DeliveryMemory> },
): Promise<StoredStaffMemory> {
  const { today } = options;
  const staff = db.as({ role: "staff", name });
  const memory = options.memory ?? newStaffMemory();
  delete memory.shelfCheck;
  Object.assign(memory, newStaffMemory());
  const deliveries = options.deliveries ?? new Map<string, DeliveryMemory>();
  deliveries.clear();
  const known = new Map<string, Known>();
  const id = (whose: string, key: string) => `${whose}\n${key}`;

  const keys = ["own", DAY(today), ...options.deliveryKeys.map((k) => DELIVERY + k)];
  const rows = await staff.query<Row>(
    `select staff_name, key, doc::text as doc, version from staff_memory where (staff_name = $1 and key = 'own') or (staff_name = '' and key = any($2::text[]))`,
    [name, keys.slice(1)],
  );
  for (const row of rows) {
    if (row.key === "own") fillOwn(memory, name, today, row.doc);
    else if (row.key === DAY(today)) fillDay(memory, today, row.doc);
    else deliveries.set(row.key.slice(DELIVERY.length), decode(row.doc) as DeliveryMemory);
  }
  // What each document is now, so `save` sees what the screens changed.
  const own = () => ownDoc(memory, name, today);
  const day = () => dayDoc(memory, today);
  const versionOf = (whose: string, key: string) => Number(rows.find((r) => r.staff_name === whose && r.key === key)?.version ?? 0);
  known.set(id(name, "own"), { doc: own(), version: versionOf(name, "own") });
  known.set(id(SHOP, DAY(today)), { doc: day(), version: versionOf(SHOP, DAY(today)) });
  for (const [key, m] of deliveries) known.set(id(SHOP, DELIVERY + key), { doc: encode(m), version: versionOf(SHOP, DELIVERY + key) });

  let saving: Promise<void> = Promise.resolve();
  const save = async () => {
    const now = [
      { whose: name, key: "own", doc: own(), soft: false },
      { whose: SHOP, key: DAY(today), doc: day(), soft: false },
      ...[...deliveries].map(([key, m]) => ({ whose: SHOP, key: DELIVERY + key, doc: encode(m), soft: false })),
    ];
    const changed = now.flatMap((d) => {
      const read = known.get(id(d.whose, d.key)) ?? { doc: "", version: 0 };
      if (d.doc === read.doc) return [];
      const soft = d.key.startsWith(DELIVERY) && read.version > 0 && withoutTime(d.doc) === withoutTime(read.doc);
      return [{ ...d, read, soft }];
    });
    if (!changed.length) return;
    const versions = await write(staff, changed);
    changed.forEach((d, i) => {
      const version = versions[i];
      if (version !== null && version !== undefined) known.set(id(d.whose, d.key), { doc: d.doc, version });
    });
  };
  return {
    memory,
    deliveries,
    // One save at a time: screens of one request may run side by side (Promise.all on a page).
    save: () => (saving = saving.then(save, save)),
  };
}

/**
 * What the Owner reads of Staff memory (never writes): every Delivery's receiving progress (Returns
 * handed to the driver, today's checks) and the shelf check's changes of `today`.
 */
export async function readStaffMemory(db: Db, today: string): Promise<{ deliveries: Map<string, DeliveryMemory>; shelfCheck: StaffMemory["shelfCheck"] }> {
  const rows = await db.as(OWNER).query<Row>(
    `select staff_name, key, doc::text as doc, version from staff_memory where staff_name = '' and (key = $1 or key like 'delivery:%')`,
    [DAY(today)],
  );
  const deliveries = new Map<string, DeliveryMemory>();
  const memory = newStaffMemory();
  for (const row of rows) {
    if (row.key === DAY(today)) fillDay(memory, today, row.doc);
    else deliveries.set(row.key.slice(DELIVERY.length), decode(row.doc) as DeliveryMemory);
  }
  return { deliveries, shelfCheck: memory.shelfCheck };
}
