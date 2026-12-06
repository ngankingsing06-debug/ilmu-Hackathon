/**
 * `npm run setup:owner -- --phone "012-888 4321" --name "Aisyah"`: creates the real shop's Owner on setup
 * day, with a starting password the team reads out to them; the app makes the Owner choose their own
 * at the first sign-in (spec "First sign-in").
 *
 * `npm run setup:owner -- --phone "012-888 4321"` later: the team's reset for a forgotten password, after
 * calling the Owner on this known number (spec "Accounts": no email). It signs out every device and lifts
 * the daily block.
 *
 * Uses the shop's database from the environment like the app (DATABASE_URL, else local PGlite in
 * STOCKVIA_DATA_DIR, default .data/shop). Run `npm run migrate` first. The password is printed once and
 * stored only as a scrypt hash.
 */
import { setUpShopOwner } from "../src/packages/screens/team.js";

function option(name: string): string | undefined {
  const args = process.argv.slice(2);
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
}

const phone = option("phone");
if (!phone) {
  console.error('Usage: npm run setup:owner -- --phone "012-888 4321" [--name "Aisyah"]');
  process.exit(1);
}
try {
  const { password, created, name } = await setUpShopOwner(process.env, { phone, name: option("name") });
  console.log(created ? `Owner ${name} created.` : `Owner ${name} reset: every device is signed out.`);
  console.log(`Starting password (read it out once; the Owner must choose their own at the next sign-in): ${password}`);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
