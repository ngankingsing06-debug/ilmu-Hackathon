import type { DemoStore } from "../packages/screens/index";

/**
 * Demo sandboxes (review r2 I-D, r3 I-1, r4 I-A/I-B): one sample bakery per visitor, a bounded
 * number alive at once (each is a whole PGlite, about 270 MB).
 *
 * - Progress survives a drop: every successful change goes into a log kept per visitor, and a
 *   dropped sandbox is rebuilt from the seed by replaying it.
 * - A drop never breaks a request: every screen call goes to the visitor's *current* sandbox
 *   (rebuilt if it was dropped), and a dropped sandbox is closed only once its calls in flight end.
 * - At most SEEDING sandboxes are seeded at the same time, so a crowd of new visitors queues
 *   instead of seeding all at once.
 * - Only a sandbox left alone for `idleMs` is dropped (r5 I-E): a crowd larger than the limit is
 *   told the demo is busy (SandboxesBusy) instead of dropping each other's sandboxes in a loop.
 * - Only the entry screen makes a new visitor (`create`); an id never seen is refused, so a made-up
 *   cookie cannot take a place.
 *
 * Kept free of Next imports so it is tested on its own (sandboxes.test.ts).
 */

/** One change a visitor made, enough to make it again on a fresh seed. */
export interface Call {
  role: "staff" | "owner";
  name?: string;
  path: string[];
  args: unknown[];
}

/** Screen reads that change nothing: not logged, so the log holds only what must be replayed. */
const READS = new Set([
  "staff.home",
  "staff.bakePlan",
  "staff.receiving.today",
  "owner.home",
  "owner.today",
  "owner.sellOut",
  "owner.wasteToday",
  "owner.returnDrafts",
  "owner.onHand",
  "owner.tracking",
  "owner.language",
  // The Quotes step (review 2026-12-04 r1, B11). Reading a reply may call ILMU: never replayed.
  "owner.purchasing.compare",
  "owner.purchasing.negotiation",
  "owner.purchasing.readReply",
  "owner.purchasing.readQuote",
  "owner.purchasing.needsYou",
  "owner.purchasing.heldOrderAsks",
  "owner.purchasing.negotiationSuppliers",
  "owner.purchasing.limits",
  "owner.purchasing.quoteEntry",
  "owner.purchasing.summary",
  "owner.purchasing.askForQuote",
]);
/**
 * Calls that set one thing to a value (the first argument names the thing): a run of them on the
 * same thing keeps only the last, as replaying the earlier ones changes nothing. Any other call is
 * logged every time it happens, except for a retry of the same identified Waste operation.
 */
const SETTERS = new Set(["owner.setLanguage", "owner.setPlanned", "owner.setBuyQuantity", "owner.editMessage", "owner.switchMessage"]);
/** A visitor's log stops growing here; a demo walk-through is well under 100 changes. */
export const MAX_LOG = 2000;
/** Logs of this many visitors are kept (a few kB each). */
const MAX_LOGS = 500;
const SEEDING = 2;

/** Pictures are not kept for replay: a camera photo replays as unreadable (checked by hand). */
const keepable = (v: unknown) => (typeof v === "string" && v.startsWith("data:") ? undefined : v);

/** Add a successful call to a visitor's log (see READS and SETTERS). */
export function logCall(log: Call[], call: Call): void {
  const key = [call.role, ...call.path].join(".");
  if (READS.has(key) || key.startsWith("owner.workspace.")) return;
  const entry: Call = { ...call, args: call.args.map(keepable) };
  if (key === "staff.throwAway") {
    const operationId = (entry.args[0] as { operationId?: string } | undefined)?.operationId;
    if (operationId && log.some((prior) =>
      prior.role === "staff" && prior.path.length === 1 && prior.path[0] === "throwAway" &&
      (prior.args[0] as { operationId?: string } | undefined)?.operationId === operationId
    )) return;
  }
  const last = log.at(-1);
  if (last && SETTERS.has(key) && [last.role, ...last.path].join(".") === key && JSON.stringify(last.args[0]) === JSON.stringify(entry.args[0])) {
    log[log.length - 1] = entry;
    return;
  }
  if (log.length < MAX_LOG) log.push(entry);
}

/** Make the logged changes again on a fresh store. A change that no longer applies is skipped. */
export async function replay(store: DemoStore, log: readonly Call[]): Promise<{ replayed: number; skipped: number }> {
  let replayed = 0;
  let skipped = 0;
  for (const call of log) {
    try {
      await callOn(store, call);
      replayed++;
    } catch {
      skipped++;
    }
  }
  return { replayed, skipped };
}

function callOn(store: DemoStore, call: Omit<Call, "args"> & { args: unknown[] }): Promise<unknown> {
  let target: unknown = call.role === "staff" ? store.staff(call.name ?? "") : store.owner();
  for (const key of call.path.slice(0, -1)) target = (target as Record<string, unknown>)[key];
  const fn = (target as Record<string, unknown>)[call.path.at(-1)!];
  if (typeof fn !== "function") return Promise.reject(new Error("not a screen call"));
  return (fn as (...a: unknown[]) => Promise<unknown>).apply(target, call.args);
}

type Sandbox = { store: Promise<DemoStore>; usedAt: number; inflight: number; dropped: boolean };

/** Every sandbox is in use: try again in a minute. */
export class SandboxesBusy extends Error {
  constructor(readonly inUse: number) {
    super(`All ${inUse} sample shops are in use. Try again in a minute.`);
  }
}
/** A visitor this server has never made a sandbox for. */
export class UnknownVisitor extends Error {
  constructor() {
    super("This demo visit has expired. Start again from the first screen.");
  }
}

export function sandboxPool({
  max,
  open,
  maxAgeMs = 60 * 60_000,
  idleMs = 60_000,
}: {
  max: number;
  open: () => Promise<DemoStore>;
  maxAgeMs?: number;
  /** A sandbox is dropped for a newcomer only after this long without a call. */
  idleMs?: number;
}) {
  const alive = new Map<string, Sandbox>();
  const logs = new Map<string, { calls: Call[]; usedAt: number }>();
  let seeding = 0;
  const waiting: (() => void)[] = [];

  async function seeded(): Promise<DemoStore> {
    if (seeding >= SEEDING) await new Promise<void>((go) => waiting.push(go));
    seeding++;
    try {
      return await open();
    } finally {
      seeding--;
      waiting.shift()?.();
    }
  }

  function logOf(id: string) {
    let entry = logs.get(id);
    if (!entry) {
      while (logs.size >= MAX_LOGS) {
        const [oldest] = [...logs.entries()].sort((a, b) => a[1].usedAt - b[1].usedAt);
        logs.delete(oldest![0]);
      }
      entry = { calls: [], usedAt: Date.now() };
      logs.set(id, entry);
    }
    entry.usedAt = Date.now();
    return entry.calls;
  }

  const closeIfDone = (box: Sandbox) => {
    if (box.dropped && box.inflight === 0) void box.store.then((s) => s.close()).catch(() => {});
  };

  /** The visitor's live sandbox, made (and replayed) if needed. Counts one call in flight. */
  function acquire(id: string, create = false): Sandbox {
    let box = alive.get(id);
    if (!box && !create && !logs.has(id)) throw new UnknownVisitor();
    if (!box) {
      while (alive.size >= max) {
        // Drop the one left alone longest, and only if it has been idle for idleMs.
        const now = Date.now();
        const idle = [...alive.entries()].filter(([, b]) => b.inflight === 0 && now - b.usedAt >= idleMs).sort((a, b) => a[1].usedAt - b[1].usedAt);
        if (!idle.length) throw new SandboxesBusy(alive.size);
        const [oldest] = idle;
        alive.delete(oldest![0]);
        oldest![1].dropped = true;
        closeIfDone(oldest![1]);
      }
      // Only now, with a place found, does a newcomer get a log (a refused one takes no log place).
      const calls = logOf(id);
      const store = (async () => {
        const fresh = await seeded();
        if (calls.length) await replay(fresh, [...calls]);
        return fresh;
      })();
      const made: Sandbox = { store, usedAt: Date.now(), inflight: 0, dropped: false };
      store.catch(() => {
        if (alive.get(id) === made) alive.delete(id); // a failed seed is tried again next time
      });
      alive.set(id, made);
      box = made;
    }
    logOf(id);
    box.usedAt = Date.now();
    box.inflight++;
    return box;
  }

  /** The visitor's page is open and someone is using it (heartbeat, r6 I-1): not idle. */
  function touch(id: string): boolean {
    const box = alive.get(id);
    if (!box) return false;
    box.usedAt = Date.now();
    return true;
  }

  function release(box: Sandbox) {
    box.inflight--;
    closeIfDone(box);
  }

  async function run<T>(id: string, work: (store: DemoStore) => Promise<T>, create = false): Promise<T> {
    const box = acquire(id, create);
    try {
      return await work(await box.store);
    } finally {
      release(box);
    }
  }

  /** A screen object (staff or owner) whose every call runs on the visitor's live sandbox. */
  function screens(id: string, role: Call["role"], name: string | undefined, path: string[] = []): never {
    const call = (...args: unknown[]) =>
      run(id, async (store) => {
        const result = await callOn(store, { role, ...(name === undefined ? {} : { name }), path, args });
        logCall(logOf(id), { role, ...(name === undefined ? {} : { name }), path, args });
        return result;
      });
    return new Proxy(call, {
      get: (_t, prop) => (typeof prop === "string" && prop !== "then" ? screens(id, role, name, [...path, prop]) : undefined),
    }) as never;
  }

  /**
   * The visitor's store. Opening it makes (or rebuilds) the sandbox and applies the hourly reset.
   * `create`: a new visitor from the entry screen; otherwise an unknown id is refused.
   */
  async function get(id: string, options: { create?: boolean } = {}): Promise<DemoStore> {
    const first = await run(
      id,
      async (store) => {
        if (await store.resetIfOlderThan(maxAgeMs)) logOf(id).length = 0;
        return store;
      },
      options.create,
    );
    return {
      today: first.today,
      get seededAt() {
        return first.seededAt;
      },
      staff: (name: string) => screens(id, "staff", name),
      owner: () => screens(id, "owner", undefined),
      reset: () =>
        run(id, async (store) => {
          await store.reset();
          logOf(id).length = 0;
        }),
      resetIfOlderThan: (maxAge: number, nowMs?: number) =>
        run(id, async (store) => {
          const did = await store.resetIfOlderThan(maxAge, nowMs);
          if (did) logOf(id).length = 0;
          return did;
        }),
      close: async () => {},
    };
  }

  return { get, touch, alive: () => alive.size };
}
