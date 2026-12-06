/**
 * What only the team does, from a terminal with the shop's database (spec "Accounts": no email, no
 * self-service reset). `npm run setup:owner` calls this on setup day and whenever the Owner forgets the
 * password: the team calls the Owner on their known number first.
 */
import type { Db } from "../db/index.js";
import { isOwnerPhone, normalizeOwnerPhone } from "./index.js";
import { hashSecret, startingPassword } from "./lib/secrets.js";

/**
 * Creates the shop's Owner (the first time, `name` needed) or resets them (found by phone): a new
 * starting password the Owner must replace at the next sign-in, every session and known device ended,
 * failures and the daily block cleared. Returns the starting password, to read out to the Owner.
 */
export async function setUpOwner(db: Db, input: { phone: string; name?: string; at: string }): Promise<{ password: string; created: boolean; name: string }> {
  if (!isOwnerPhone(input.phone)) throw new Error("The phone number is 8 to 15 digits, like 012-888 4321");
  const phone = normalizeOwnerPhone(input.phone);
  const password = startingPassword();
  const hash = await hashSecret(password);
  return db.as({ role: "owner", name: "team" }).transaction(async (tx) => {
    const owners = await tx.query<{ id: number; name: string; phone: string | null }>(`select id::int as id, name, phone from users where role = 'owner' order by id`);
    let owner = owners.find((o) => o.phone === phone);
    const created = !owner;
    if (!owner) {
      if (owners.length) throw new Error(`This shop already has an Owner (${owners[0]!.name}, phone ending ${owners[0]!.phone?.slice(-4) ?? "not set"}). Reset them with their own number.`);
      const name = input.name?.trim();
      if (!name) throw new Error("The first Owner needs a name: --name");
      [owner] = await tx.query<{ id: number; name: string; phone: string }>(`insert into users (name, role, phone) values ($1, 'owner', $2) returning id::int as id, name, phone`, [name, phone]);
    }
    await tx.query(
      `update users set secret_hash = $2, must_change_password = true, new_devices_blocked_at = null, session_version = session_version + 1 where id = $1`,
      [owner!.id, hash],
    );
    await tx.query(`delete from known_devices where user_id = $1`, [owner!.id]);
    await tx.query(`delete from sign_in_failures where user_id = $1`, [owner!.id]);
    return { password, created, name: owner!.name };
  });
}
