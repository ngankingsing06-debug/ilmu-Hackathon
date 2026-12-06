// The real shop's Postgres pool (spec "Runtime and hosting", ticket real-shop/14): each Vercel function
// instance holds at most one connection to Supabase's transaction pooler, and opening the store runs no
// migration (that is the deploy step, `npm run migrate`). pg's Pool is replaced by a recorder here: the
// options it was made with are the observable fact, and no server is needed.
import { describe, expect, it, vi } from "vitest";

const pools: { options: { connectionString?: string; max?: number }; connects: number }[] = [];
vi.mock("pg", () => {
  class Pool {
    record: (typeof pools)[number];
    constructor(options: { connectionString?: string; max?: number }) {
      this.record = { options, connects: 0 };
      pools.push(this.record);
    }
    connect() {
      this.record.connects++;
      throw new Error("no server in this test");
    }
    end() {
      return Promise.resolve();
    }
  }
  return { default: { Pool, types: { getTypeParser: () => (v: string) => v } } };
});

describe("the shop's database on Postgres", () => {
  it("is one connection per instance, and opening it migrates nothing", async () => {
    const { openShopDb } = await import("../shop.js");
    const db = await openShopDb({ DATABASE_URL: " postgres://shop@pooler.example:6543/postgres " });
    expect(pools).toEqual([{ options: expect.objectContaining({ connectionString: "postgres://shop@pooler.example:6543/postgres", max: 1 }), connects: 0 }]);
    await db.close();
  });

  it("on Vercel, refuses to start without DATABASE_URL: a function's disk is not the shop's database", async () => {
    const { openShopDb } = await import("../shop.js");
    await expect(openShopDb({ VERCEL: "1" })).rejects.toThrow(/DATABASE_URL is missing/);
    await expect(openShopDb({ VERCEL: "1", DATABASE_URL: "  " })).rejects.toThrow(/DATABASE_URL is missing/);
    expect(pools).toHaveLength(1);
  });
});
