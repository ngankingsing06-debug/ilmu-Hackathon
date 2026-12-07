/**
 * The Owner's POS connection screens (design 36–43): pos-sync with the sample-data switch, the run after a
 * sales import (ticket 13) and the agent log around it. The same calls serve the phone and the computer pages.
 */
import type { PosFeed } from "../../connections/index.js";
import { OWNER, type Db } from "../../db/index.js";
import type { Bakery } from "../../day/index.js";
import { posSyncFor, type PosPreview, type PosStatus, type PosSync, type PosSyncResult } from "../../pos-sync/index.js";
import { sampleDataFor, type SampleCounts } from "../../sample-data/index.js";

export type { PosPreview, PosStatus, PosSyncResult };

export interface OwnerPos {
  status: PosSync["status"];
  connect: PosSync["connect"];
  /** Screen 38: the first pull's counts, and the sample data that goes first (null when there is none). */
  preview(): Promise<PosPreview & { sample: SampleCounts | null }>;
  importFirst(options: { switchFromSample: boolean }): ReturnType<PosSync["importFirst"]>;
  sync: PosSync["sync"];
  replaceKey: PosSync["replaceKey"];
  notified: PosSync["notified"];
  undo: PosSync["undo"];
  disconnect: PosSync["disconnect"];
}

export function posScreens(bakery: Bakery, db: Db, options: {
  now: () => string; feedFor: (key: string) => PosFeed; secret: string; notifyUrl: string | null;
  /** The sample data goes first (setup's switch, with its log line and forgetting the Owner's memory of it). */
  switchFromSample: () => Promise<SampleCounts>;
  afterImport?: () => Promise<void>;
}): OwnerPos {
  const owner = db.as(OWNER);
  const pos = () => posSyncFor(owner, { feedFor: options.feedFor, secret: options.secret, now: options.now, notifyUrl: options.notifyUrl });
  const log = bakery.events(OWNER);
  const sample = () => sampleDataFor(owner);
  /** A check that brought sales runs the after-import work; trouble is logged once per check. */
  const after = async (result: PosSyncResult) => {
    if (result.ok && (result.receipts || result.cancelled)) {
      await log.record({ kind: "imported", by: "agent", at: options.now(), reason: `Sales from Loyverse (${result.lines} lines)`, counts: { lines: result.lines, receipts: result.receipts, cancelled: result.cancelled } });
      await options.afterImport?.();
    } else if (!result.ok && result.state !== "not-connected") {
      await log.record({ kind: "held", by: "agent", at: options.now(), reason: `Loyverse check: ${result.reason}`.slice(0, 500) });
    }
    return result;
  };
  return {
    status: () => pos().status(),
    async connect(input) {
      const done = await pos().connect(input);
      if (done.kind === "connected") await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Connected Loyverse (${done.store})` });
      return done;
    },
    async preview() {
      const counts = await pos().preview();
      return { ...counts, sample: (await sample().present()) ? await sample().preview() : null };
    },
    async importFirst({ switchFromSample }) {
      if (await sample().present()) {
        if (!switchFromSample) throw new Error("The starter data goes first: tick “Remove the starter data and import”");
        await options.switchFromSample();
      }
      const done = await pos().importFirst();
      await log.record({
        kind: "imported", by: "person", at: options.now(),
        reason: `Imported the shop's sales from Loyverse (${done.lines} lines${done.covers ? `, ${done.covers.from} to ${done.covers.to}` : ""})`,
        counts: { lines: done.lines, receipts: done.receipts },
        ...(done.importId !== null ? { subject: { importId: done.importId } } : {}),
      });
      if (done.importId !== null) await options.afterImport?.();
      return done;
    },
    sync: async () => after(await pos().sync()),
    async replaceKey(key) {
      const result = await pos().replaceKey(key);
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: "Replaced the Loyverse key" });
      return after(result);
    },
    notified: async (rawBody) => after(await pos().notified(rawBody)),
    async undo() {
      const done = await pos().undo();
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Undid the Loyverse import (${done.lines} lines) and disconnected`, counts: done });
      return done;
    },
    async disconnect() {
      await pos().disconnect();
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: "Disconnected Loyverse; the sales already in stay" });
    },
  };
}
