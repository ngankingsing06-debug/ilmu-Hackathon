// The agent's log (ticket real-shop/04): append-only, kept across a restart, the Owner's only.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { agentEventsFor } from "../index.js";

const dirs: string[] = [];
const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close().catch(() => undefined);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const onDisk = async (dir: string) => {
  const db = await openDb({ dataDir: dir });
  open.push(db);
  return db;
};

describe("the agent's event log", () => {
  it("keeps every event across a restart, in time order, with who did it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stockvia-events-"));
    dirs.push(dir);
    const first = await onDisk(dir);
    const log = agentEventsFor(first.as(OWNER));
    await log.record({ kind: "read", by: "agent", at: "2026-12-04T07:00:00+08:00", counts: { replies: 1 } });
    await log.record({ kind: "imported", by: "person", at: "2026-12-03T21:20:00+08:00", counts: { lines: 312, receipts: 41 } });
    await log.record({ kind: "held", by: "agent", at: "2026-12-04T07:05:00+08:00", reason: "RM 34.00 is 34% above their last price", subject: { negotiationId: 9 } });
    await first.close();
    open.splice(open.indexOf(first), 1);

    const again = await onDisk(dir);
    const events = await agentEventsFor(again.as(OWNER)).list({ from: "2026-12-01T00:00:00+08:00", to: "2026-12-05T00:00:00+08:00" });
    expect(events.map((e) => [e.kind, e.actor, e.actorName, e.counts, e.reason])).toEqual([
      ["imported", "owner", "Owner", { lines: 312, receipts: 41 }, null],
      ["read", "agent", "Stockvia", { replies: 1 }, null],
      ["held", "agent", "Stockvia", {}, "RM 34.00 is 34% above their last price"],
    ]);
    expect(events[2]!.subject).toEqual({ negotiationId: 9 });
    expect(new Date(events[0]!.at).toISOString()).toBe("2026-12-03T13:20:00.000Z");
  });

  it("is the Owner's only: Staff can neither read nor add to it", async () => {
    const db = await openDb();
    open.push(db);
    await agentEventsFor(db.as(OWNER)).record({ kind: "read", by: "agent", at: "2026-12-04T07:00:00+08:00" });
    await expect(db.as(STAFF).query(`select * from agent_events`)).rejects.toThrow(/permission denied/);
    await expect(agentEventsFor(db.as(STAFF)).list({ from: "2026-12-01T00:00:00+08:00", to: "2026-12-05T00:00:00+08:00" })).rejects.toThrow(/permission denied/);
    await expect(agentEventsFor(db.as(STAFF)).record({ kind: "read", by: "agent", at: "2026-12-04T07:00:00+08:00" })).rejects.toThrow(/permission denied/);
  });

  it("is append-only: nobody changes or removes an event, not even the Owner", async () => {
    const db = await openDb();
    open.push(db);
    await agentEventsFor(db.as(OWNER)).record({ kind: "read", by: "agent", at: "2026-12-04T07:00:00+08:00" });
    await expect(db.as(OWNER).query(`update agent_events set kind = 'held'`)).rejects.toThrow(/permission denied/);
    await expect(db.as(OWNER).query(`delete from agent_events`)).rejects.toThrow(/permission denied/);
    await expect(db.as(OWNER).query(`truncate agent_events`)).rejects.toThrow(/permission denied/);
    expect(await agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00+08:00", to: "2026-12-05T00:00:00+08:00" })).toHaveLength(1);
  });

  it("refuses an event it could not count: an unknown kind, a count that is not a number, a time that is not a time", async () => {
    const db = await openDb();
    open.push(db);
    const log = agentEventsFor(db.as(OWNER));
    await expect(log.record({ kind: "deleted" as never, by: "agent", at: "2026-12-04T07:00:00+08:00" })).rejects.toThrow(/kind/);
    await expect(log.record({ kind: "read", by: "agent", at: "2026-12-04T07:00:00+08:00", counts: { replies: Number.NaN } })).rejects.toThrow(/count/);
    await expect(log.record({ kind: "read", by: "agent", at: "yesterday" })).rejects.toThrow(/time/);
  });
});
