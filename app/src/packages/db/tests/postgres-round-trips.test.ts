import { describe, expect, it } from "vitest";
import { onPool, STAFF, type PoolLike } from "../index.js";

/**
 * Every statement to Supabase is a round trip (about 2 ms from Vercel sin1; 35 ms from a laptop). The Owner's home
 * page made about 100 queries, and each cost 7 round trips (begin, three settings, the statement, a role check,
 * commit): 700 round trips, 1.5–2 s per page (diagnosis 2026-12-07). A Session's query now costs 3: begin with the
 * settings, the statement, the role check with commit.
 */
function fakePool(fail?: (sql: string) => boolean) {
  const sent: string[] = [];
  const pool: PoolLike = {
    connect: async () => ({
      query: async (sql: string, params?: unknown[]) => {
        sent.push(sql);
        if (fail?.(sql)) throw new Error("A statement changed the Session's role: not allowed in a Session");
        return { rows: params ? [{ n: 1 }] : [] };
      },
      release: () => undefined,
    }),
    end: async () => undefined,
  };
  return { pool, sent };
}

describe("a Session on Postgres (round trips)", () => {
  it("sends one query in 3 round trips: begin with the Session's settings, the statement, the role check with commit", async () => {
    const { pool, sent } = fakePool();
    const rows = await onPool(pool).as(STAFF).query(`select count(*) as n from recipes where id = $1`, [7]);
    expect(rows).toEqual([{ n: 1 }]);
    expect(sent).toHaveLength(3);
    expect(sent[0]).toMatch(/^begin;/);
    expect(sent[0]).toContain(`set_config('role', 'rotipilot_staff', true)`);
    expect(sent[0]).toContain(`set_config('timezone', 'Asia/Kuala_Lumpur', true)`);
    expect(sent[0]).toContain(`set_config('app.actor_name', 'Staff', true)`);
    expect(sent[1]).toBe(`select count(*) as n from recipes where id = $1`);
    expect(sent[2]).toMatch(/current_user <> 'rotipilot_staff'/);
    expect(sent[2]).toMatch(/;\s*commit$/);
  });

  it("rolls back when the role check fails, so nothing a role-changing statement did is kept", async () => {
    const { pool, sent } = fakePool((sql) => sql.includes("current_user"));
    await expect(onPool(pool).as(STAFF).query(`select 1`)).rejects.toThrow(/not allowed/);
    expect(sent.at(-1)).toBe("rollback");
  });

  it("writes the actor's name as a quoted literal, whatever it contains", async () => {
    const { pool, sent } = fakePool();
    await onPool(pool).as({ role: "staff", name: "Siti's'); drop table recipes; --" }).query(`select 1`);
    expect(sent[0]).toContain(`set_config('app.actor_name', 'Siti''s''); drop table recipes; --', true)`);
  });
});
