// The negotiation loop's tables are the Owner's (ADR-0006): they carry buying prices and limits. Staff get
// nothing; the agent's notes are append-only; nobody deletes a Supplier's part of a round.
import { describe, expect, it } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";

const TABLES = ["quote_rounds", "round_suppliers", "round_offers", "round_notes", "paused_messages"];

describe("who may touch the negotiation loop's records", () => {
  it("Staff can read none of them", async () => {
    const db = await openDb();
    for (const table of TABLES) await expect(db.as(STAFF).query(`select * from ${table}`)).rejects.toThrow(/permission denied/);
    await expect(db.as(STAFF).query(`select auto_send from agent_settings`)).rejects.toThrow(/permission denied/);
  });

  it("the Owner can neither change nor remove the agent's notes, nor delete a round", async () => {
    const db = await openDb();
    const o = db.as(OWNER);
    const [s] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Supplier B', '60111000002') returning id`);
    const [r] = await o.query<{ id: number }>(`insert into quote_rounds (opened_at, need_by) values (now(), current_date) returning id`);
    const [rs] = await o.query<{ id: number }>(`insert into round_suppliers (round_id, supplier_id, status) values ($1, $2, 'asked') returning id`, [r!.id, s!.id]);
    await o.query(`insert into round_notes (round_supplier_id, at, kind) values ($1, now(), 'asked')`, [rs!.id]);
    await expect(o.query(`update round_notes set kind = 'read'`)).rejects.toThrow(/permission denied/);
    await expect(o.query(`delete from round_notes`)).rejects.toThrow(/permission denied/);
    for (const table of ["quote_rounds", "round_suppliers", "round_offers", "paused_messages"]) await expect(o.query(`delete from ${table}`)).rejects.toThrow(/permission denied/);
    // A Supplier is waited on in one round at a time.
    const [r2] = await o.query<{ id: number }>(`insert into quote_rounds (opened_at, need_by) values (now(), current_date) returning id`);
    await expect(o.query(`insert into round_suppliers (round_id, supplier_id, status) values ($1, $2, 'asked')`, [r2!.id, s!.id])).rejects.toThrow(/round_suppliers_one_waiting/);
  });
});
