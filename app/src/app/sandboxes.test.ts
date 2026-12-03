import { describe, expect, it } from "vitest";
import { openDemoStore } from "../packages/screens/index";
import { SandboxesBusy, sandboxPool, UnknownVisitor } from "./sandboxes";

const SLOW = 120_000;

describe("demo sandboxes (review r3 I-1)", () => {
  it(
    "a visitor whose sandbox was dropped for another comes back to the same state",
    async () => {
      const pool = sandboxPool({ max: 1, open: () => openDemoStore(), idleMs: 0 });

      const a = await pool.get("judge-a", { create: true });
      await a.staff("Aina").confirmBakePlan({});
      const waste = { ingredient: "Cream", quantity: 0.5, reason: "Expired", operationId: "a".repeat(32) };
      await a.staff("Aina").throwAway(waste);
      await a.staff("Aina").throwAway(waste);
      const r = a.staff("Hafiz").receiving;
      await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
      await r.photographGoods("ladang-telur", "eggs-goods.jpg");
      const eggs = (await r.open("ladang-telur")).lines[0]!;
      await r.decide("ladang-telur", eggs.id, 6);

      const b = await pool.get("judge-b", { create: true }); // only one fits: A's sandbox is dropped
      expect((await b.staff("Aina").bakePlan()).confirmed).toBe(false);
      expect(pool.alive()).toBe(1);

      const back = await pool.get("judge-a");
      expect((await back.staff("Aina").bakePlan()).confirmed).toBe(true);
      await back.staff("Aina").throwAway(waste);
      expect(await back.owner().wasteToday()).toEqual([expect.objectContaining({ ingredient: "Cream", quantity: 0.5 })]);
      const draft = await back.staff("Aina").receiving.open("ladang-telur");
      expect(draft.lines[0]!.decided).toEqual({ accepted: 294, rejected: 6 });
      expect((await back.staff("Aina").receiving.today())[0]!.state).toBe("in_progress");
    },
    SLOW,
  );

  it(
    "Reset empties the visitor's log, so a rebuilt sandbox is the plain seed again",
    async () => {
      const pool = sandboxPool({ max: 1, open: () => openDemoStore(), idleMs: 0 });
      const a = await pool.get("judge-a", { create: true });
      await a.staff("Aina").confirmBakePlan({});
      await a.reset();
      await pool.get("judge-b", { create: true });
      expect((await (await pool.get("judge-a")).staff("Aina").bakePlan()).confirmed).toBe(false);
    },
    SLOW,
  );

  it(
    "the same change made twice is replayed twice (r4 I-B)",
    async () => {
      const pool = sandboxPool({ max: 1, open: () => openDemoStore(), idleMs: 0 });
      const a = await pool.get("judge-a", { create: true });
      await a.staff("Aina").throwAway({ ingredient: "Cream", quantity: 1, reason: "Dropped" });
      await a.staff("Aina").throwAway({ ingredient: "Cream", quantity: 1, reason: "Dropped" });
      await pool.get("judge-b", { create: true });
      const back = await pool.get("judge-a");
      expect(await back.owner().wasteToday()).toEqual([expect.objectContaining({ ingredient: "Cream", quantity: 2 })]);
    },
    SLOW,
  );

  it(
    "a sandbox with a call running is never dropped: that call finishes and newcomers are told the demo is busy (r4 I-A, r5 I-E)",
    async () => {
      const pool = sandboxPool({ max: 1, open: () => openDemoStore(), idleMs: 0 });
      const a = await pool.get("judge-a", { create: true });
      await a.staff("Aina").confirmBakePlan({});
      // A has a call in flight: B and C cannot drop A's sandbox, they are told the demo is busy.
      const [home, b, c] = await Promise.allSettled([a.staff("Aina").home(), pool.get("judge-b", { create: true }), pool.get("judge-c", { create: true })]);
      expect(home.status === "fulfilled" && home.value.bakePlan.confirmed).toBe(true);
      expect([b, c].map((r) => r.status === "rejected" && r.reason instanceof SandboxesBusy)).toEqual([true, true]);
      // The same handle keeps working: its calls go to A's rebuilt sandbox.
      expect((await a.staff("Aina").bakePlan()).confirmed).toBe(true);
      expect(pool.alive()).toBe(1);
    },
    SLOW,
  );

  it(
    "a crowd larger than the limit is told the demo is busy, and no one in use is dropped (r5 I-E)",
    async () => {
      const pool = sandboxPool({ max: 1, open: () => openDemoStore(), idleMs: 60_000 });
      const a = await pool.get("judge-a", { create: true });
      await a.staff("Aina").confirmBakePlan({});
      await expect(pool.get("judge-b", { create: true })).rejects.toBeInstanceOf(SandboxesBusy);
      expect((await a.staff("Aina").bakePlan()).confirmed).toBe(true); // A was not dropped
    },
    SLOW,
  );

  it("a made-up visitor id cannot make a sandbox: only the entry screen can (r5 I-E)", async () => {
    const pool = sandboxPool({ max: 1, open: () => openDemoStore() });
    await expect(pool.get("made-up")).rejects.toBeInstanceOf(UnknownVisitor);
    expect(pool.alive()).toBe(0);
  });

  it(
    "a visitor whose page is open (heartbeat) is not idle, so a newcomer cannot take their place (r6 I-1)",
    async () => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const pool = sandboxPool({ max: 1, open: () => openDemoStore(), idleMs: 300 });
      await pool.get("judge-a", { create: true });
      await sleep(200);
      expect(pool.touch("judge-a")).toBe(true); // A is reading a screen
      await sleep(200);
      await expect(pool.get("judge-b", { create: true })).rejects.toBeInstanceOf(SandboxesBusy);
      await sleep(350); // A closed the tab: no heartbeat
      await expect(pool.get("judge-b", { create: true })).resolves.toBeTruthy();
      expect(pool.touch("unknown")).toBe(false);
    },
    SLOW,
  );
});

