/**
 * The Owner's memory kept in Postgres (`owner_memory`, migration 0019) for the real shop, where a
 * request may land on a fresh function instance. The demo keeps the same `OwnerMemory` in its process.
 *
 * One JSON document per kind, each with a version. `load` fills a fresh memory; `save` writes only the
 * kinds that changed since, each only if its row is still the version that was read (compare-and-set),
 * all in one transaction: two requests at once never silently overwrite each other.
 */
import { OWNER, type Db } from "../../db/index.js";
import { decode, encode, MemoryConflict } from "./memory-json.js";
import { newOwnerMemory, type OwnerMemory } from "./owner.js";

/** Which fields of the memory live in which document. Related fields share a document, so they change together. */
const KINDS = {
  plan: ["planSuggested", "planEdited", "planVersion", "retailPlan"],
  buy: ["buyStockVersion", "buyVersion", "buySuggested", "buyExtras", "seasonRound"],
  messages: ["texts", "off", "skipped", "sent", "prices"],
  replies: ["replies"],
  pos: ["lastPosImport", "posAttempts", "posFormat"],
  quotes: ["firstQuotes", "quoteRequests", "useQuotes", "applied", "quoteLines", "quoteBase"],
  settings: ["language"],
} as const satisfies Record<string, readonly (keyof OwnerMemory)[]>;
type Kind = keyof typeof KINDS;

// A new field of OwnerMemory that no kind names would silently never be saved: this stops the build.
type Unsaved = Exclude<keyof OwnerMemory, (typeof KINDS)[Kind][number]>;
const everyFieldSaved: [Unsaved] extends [never] ? true : { unsavedFields: Unsaved } = true;
void everyFieldSaved;

/** Thrown when another request changed the same memory between this request's read and its write. */
export { MemoryConflict as OwnerMemoryConflict } from "./memory-json.js";

const documentOf = (memory: OwnerMemory, kind: Kind) => encode(Object.fromEntries(KINDS[kind].map((field) => [field, memory[field]])));

export interface StoredOwnerMemory {
  /** The memory as stored (the object passed in, filled in place). */
  memory: OwnerMemory;
  /** Write what changed since `load` (or since the last save). Throws OwnerMemoryConflict. */
  save(): Promise<void>;
}

/** `memory`: the object the screens hold; it is reset to the stored memory, and `save` writes its changes. */
export async function loadOwnerMemory(db: Db, memory: OwnerMemory = newOwnerMemory()): Promise<StoredOwnerMemory> {
  const owner = db.as(OWNER);
  Object.assign(memory, newOwnerMemory());
  const known = new Map<Kind, { doc: string; version: number }>();
  for (const row of await owner.query<{ kind: string; doc: string; version: number }>(`select kind, doc::text as doc, version from owner_memory`)) {
    if (!Object.hasOwn(KINDS, row.kind)) continue;
    const kind = row.kind as Kind;
    const stored = decode(row.doc) as Record<string, unknown>;
    for (const field of KINDS[kind]) if (Object.hasOwn(stored, field)) Object.assign(memory, { [field]: stored[field] });
    known.set(kind, { doc: documentOf(memory, kind), version: Number(row.version) });
  }
  for (const kind of Object.keys(KINDS) as Kind[]) if (!known.has(kind)) known.set(kind, { doc: documentOf(memory, kind), version: 0 });

  let saving: Promise<void> = Promise.resolve();
  const write = async () => {
    const changed = (Object.keys(KINDS) as Kind[]).map((kind) => ({ kind, doc: documentOf(memory, kind) })).filter(({ kind, doc }) => doc !== known.get(kind)!.doc);
    if (!changed.length) return;
    const versions = await owner.transaction(async (tx) => {
      const written: number[] = [];
      for (const { kind, doc } of changed) {
        const read = known.get(kind)!.version;
        const [row] = read === 0
          ? await tx.query<{ version: number }>(`insert into owner_memory (kind, doc, version) values ($1, $2::jsonb, 1) on conflict (kind) do nothing returning version`, [kind, doc])
          : await tx.query<{ version: number }>(
              `update owner_memory set doc = $2::jsonb, version = version + 1, updated_at = now() where kind = $1 and version = $3 returning version`,
              [kind, doc, read],
            );
        if (row) {
          written.push(Number(row.version));
          continue;
        }
        // Someone else wrote first. Writing the same document they wrote is no conflict.
        const [now] = await tx.query<{ version: number; same: boolean }>(`select version, doc = $2::jsonb as same from owner_memory where kind = $1`, [kind, doc]);
        if (!now?.same) throw new MemoryConflict();
        written.push(Number(now.version));
      }
      return written;
    });
    changed.forEach(({ kind, doc }, i) => known.set(kind, { doc, version: versions[i]! }));
  };
  return {
    memory,
    // One save at a time: screens of one request may run side by side (Promise.all on a page).
    save: () => (saving = saving.then(write, write)),
  };
}

/**
 * After switching from the sample data (ticket real-shop/18): each document that names a sample row (SMP-)
 * goes back to its defaults, field by field of that document, so related fields stay consistent. The Owner's
 * language and POS column mapping are the shop's own and always stay.
 */
export async function forgetSampleMemory(db: Db): Promise<void> {
  const stored = await loadOwnerMemory(db);
  const fresh = newOwnerMemory();
  const kept = new Set<keyof OwnerMemory>(["language", "posFormat"]);
  for (const kind of Object.keys(KINDS) as Kind[]) {
    if (!documentOf(stored.memory, kind).includes("SMP-")) continue;
    for (const field of KINDS[kind]) if (!kept.has(field)) Object.assign(stored.memory, { [field]: fresh[field] });
  }
  await stored.save();
}
