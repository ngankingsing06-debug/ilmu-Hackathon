// The shift report (GLOSSARY "Shift Report", design pic/stockvia-shop-4-purchasing.png 17): what the clerk
// did since the Owner last looked, and the Owner's minutes this week against their own baseline. Every
// number here comes from a test day written into the log, not from the code's own arithmetic.
import { afterEach, describe, expect, it } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { agentEventsFor, type NewAgentEvent } from "../index.js";

const open: Db[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close().catch(() => undefined);
});

/** Malaysia time on a day of the week of Mon 30 Nov – Sun 6 Dec 2026. */
const myt = (day: string, time: string) => `2026-${day}T${time}:00+08:00`;

async function testDay() {
  const db = await openDb();
  open.push(db);
  const o = db.as(OWNER);
  const [supplier] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Supplier B', '60123456789') returning id`);
  const [butter] = await o.query<{ id: number }>(`insert into ingredients (name, unit) values ('Butter 250 g', 'pcs') returning id`);
  const log = agentEventsFor(o);
  const events: NewAgentEvent[] = [
    // Last week (Sun 29 Nov): not this week's minutes.
    { kind: "foreground", by: "person", at: myt("11-29", "20:00"), counts: { seconds: 600 }, subject: { page: "/owner" } },
    { kind: "baseline", by: "person", at: myt("11-29", "20:01"), counts: { minutesPerWeek: 47, outsideImport: 2 } },
    // Mon: a look at the home page.
    { kind: "seen", by: "person", at: myt("11-30", "08:00") },
    { kind: "foreground", by: "person", at: myt("11-30", "08:04"), counts: { seconds: 240 }, subject: { page: "/owner" } },
    // Thu evening: the Owner uploads the POS export and looks; the visit ends at 21:35.
    { kind: "seen", by: "person", at: myt("12-03", "21:00") },
    { kind: "foreground", by: "person", at: myt("12-03", "21:10"), counts: { seconds: 120 }, subject: { page: "/owner" } },
    { kind: "imported", by: "person", at: myt("12-03", "21:20"), counts: { lines: 312, receipts: 41 } },
    { kind: "sent", by: "person", at: myt("12-03", "21:30"), subject: { orderId: 4 } },
    { kind: "foreground", by: "person", at: myt("12-03", "21:35"), counts: { seconds: 300 }, subject: { page: "/owner/messages" } },
    // Overnight and Fri morning, nobody pressing a button.
    { kind: "drafted", by: "agent", at: myt("12-03", "23:00"), counts: { requests: 3 } },
    { kind: "read", by: "agent", at: myt("12-04", "07:00"), counts: { replies: 1 } },
    { kind: "read", by: "agent", at: myt("12-04", "07:01"), counts: { replies: 1 } },
    { kind: "read", by: "agent", at: myt("12-04", "07:02"), counts: { replies: 2 } },
    { kind: "held", by: "agent", at: myt("12-04", "07:05"), reason: "Butter 34% above their last price", subject: { supplierId: supplier!.id, ingredientId: butter!.id } },
    { kind: "chased", by: "agent", at: myt("12-04", "07:10"), subject: { supplierId: supplier!.id } },
  ];
  for (const e of events) await log.record(e);
  return log;
}

describe("the shift report", () => {
  it("counts what the clerk did since the Owner last looked, and the Owner's time this week", async () => {
    const log = await testDay();
    const report = await log.shift(myt("12-04", "08:00"));
    expect(report.since).toBe("2026-12-03T13:35:00.000Z"); // Thu 21:35, the end of the last visit
    expect(report.read).toBe(4);
    expect(report.drafted).toBe(3);
    expect(report.chased).toBe(1);
    expect(report.held).toEqual({ count: 1, items: [{ supplier: "Supplier B", item: "Butter 250 g", reason: "Butter 34% above their last price", at: "2026-12-03T23:05:00.000Z" }] });
    // The import and the order sent were during the Owner's own visit, before "since".
    expect(report.imported).toEqual({ files: 0, lines: 0 });
    expect(report.sent).toBe(0);
    expect(report.week).toEqual({
      from: "2026-11-30",
      // 240 + 120 + 300 s in Stockvia = 11 min, plus one POS export outside it at the stated 2 min.
      measuredMinutes: 11,
      estimatedMinutes: 2,
      minutes: 13,
      taps: 2, // the import and "Yes, sent"
      yesTapsSaved: 0,
      baseline: 47,
      cap: 15, // under 15 a week and under half of 47
      saved: 34,
      over: false,
    });
  });

  it("stays the same while the Owner keeps looking, and starts again after they were away", async () => {
    const log = await testDay();
    await log.record({ kind: "seen", by: "person", at: myt("12-04", "08:00") });
    expect((await log.shift(myt("12-04", "08:20"))).read).toBe(4);

    await log.record({ kind: "read", by: "agent", at: myt("12-04", "11:00"), counts: { replies: 1 } });
    const later = await log.shift(myt("12-04", "12:00"));
    expect(later.since).toBe("2026-12-04T00:00:00.000Z"); // Fri 08:00
    expect(later.read).toBe(1);
    expect(later.held.count).toBe(0);
  });

  it("shows the last 7 days on the first look, and no saving without a stated baseline", async () => {
    const db = await openDb();
    open.push(db);
    const log = agentEventsFor(db.as(OWNER));
    await log.record({ kind: "read", by: "agent", at: myt("11-20", "09:00"), counts: { replies: 1 } });
    await log.record({ kind: "read", by: "agent", at: myt("12-01", "09:00"), counts: { replies: 1 } });
    // This visit's first minute: the Owner has not been here before.
    await log.record({ kind: "foreground", by: "person", at: myt("12-04", "07:59"), counts: { seconds: 20 } });
    const report = await log.shift(myt("12-04", "08:00"));
    expect(report.since).toBeNull();
    expect(report.read).toBe(1);
    expect(report.week).toMatchObject({ measuredMinutes: 1, estimatedMinutes: null, minutes: 1, baseline: null, cap: 15, saved: null, over: false });
  });

  it("starts the week on Monday in Malaysia, whatever the server's zone", async () => {
    const db = await openDb();
    open.push(db);
    const log = agentEventsFor(db.as(OWNER));
    // Sun 6 Dec 23:50 and Mon 7 Dec 00:10 in Kuala Lumpur (both Sunday in UTC).
    await log.record({ kind: "foreground", by: "person", at: "2026-12-06T15:50:00Z", counts: { seconds: 120 } });
    await log.record({ kind: "foreground", by: "person", at: "2026-12-06T16:10:00Z", counts: { seconds: 60 } });
    const monday = await log.shift("2026-12-06T16:30:00Z");
    expect(monday.week).toMatchObject({ from: "2026-12-07", measuredMinutes: 1 });
    const sunday = await log.shift("2026-12-06T15:55:00Z");
    expect(sunday.week).toMatchObject({ from: "2026-11-30", measuredMinutes: 2 });
  });

  it("says when the week is over the cap", async () => {
    const db = await openDb();
    open.push(db);
    const log = agentEventsFor(db.as(OWNER));
    await log.record({ kind: "baseline", by: "person", at: myt("11-29", "20:00"), counts: { minutesPerWeek: 20 } });
    await log.record({ kind: "foreground", by: "person", at: myt("12-01", "09:00"), counts: { seconds: 11 * 60 } });
    const report = await log.shift(myt("12-04", "08:00"));
    expect(report.week).toMatchObject({ minutes: 11, cap: 10, saved: 9, over: true });
  });
});
