/**
 * The team's own jobs on the real shop's database (no screen calls these): `npm run setup:owner`
 * creates the Owner on setup day, or resets a forgotten password after the team called the Owner.
 */
import { setUpOwner } from "../auth/team.js";
import { openShopDb } from "./shop.js";

type Env = Record<string, string | undefined>;

/**
 * Creates or resets the shop's Owner (see `setUpOwner`) on the shop's database from `env`: the starting
 * password to read out, which the Owner must replace at the next sign-in. Every device is signed out.
 */
export async function setUpShopOwner(env: Env, input: { phone: string; name?: string }) {
  const db = await openShopDb(env);
  try {
    return await setUpOwner(db, { ...input, at: new Date().toISOString() });
  } finally {
    await db.close();
  }
}
