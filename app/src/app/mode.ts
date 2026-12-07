/**
 * The app is the shop (ticket real-shop/22 removed the demo mode): the real shop's project and the judges' project
 * on the sample shop run the same code. `STOCKVIA_MODE` may stay set to `shop`; any other value is an environment
 * written for the old demo and stops the server, so it is fixed instead of guessed.
 */
type Env = Record<string, string | undefined>;

/** Signing secrets shorter than this are refused (the auth package asks for the same). */
export const MIN_SECRET = 32;

export function checkMode(env: Env = process.env): void {
  const mode = env.STOCKVIA_MODE?.trim();
  if (mode && mode !== "shop") throw new Error(`STOCKVIA_MODE is "${mode}": the demo mode is gone. Set it to "shop" or remove it.`);
}

/**
 * The shop's two signing keys: SESSION_SECRET signs the merchant session, COOKIE_SECRET the app's other
 * signed cookies. Each at least 32 characters, and different, so one leaked key cannot forge the other.
 * Without them every function instance would sign with its own random key and sign people out at random.
 */
export function checkShopSecrets(env: Env = process.env): void {
  const missing = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Shop mode cannot start: ${name} is missing. Set it to a random string of at least ${MIN_SECRET} characters.`);
    if (value.length < MIN_SECRET) throw new Error(`Shop mode cannot start: ${name} must be at least ${MIN_SECRET} characters (it has ${value.length}).`);
    return value;
  };
  const session = missing("SESSION_SECRET");
  const cookie = missing("COOKIE_SECRET");
  if (session === cookie) throw new Error("Shop mode cannot start: SESSION_SECRET and COOKIE_SECRET must differ.");
}

/** A running server (`next start`, Vercel); `next dev` and the tests are not. */
const production = (env: Env) => env.NODE_ENV === "production";

/**
 * The shop's public address (STOCKVIA_SHOP_URL): HitPay sends customers back to it and the shared shop link
 * names it. A production shop refuses to start without it, so the address is never read from a request's
 * Host or X-Forwarded-Host header, which the caller chooses (review r2 nit). A local run may go without it.
 */
export function checkShopUrl(env: Env = process.env): void {
  if (!production(env)) return;
  const value = env.STOCKVIA_SHOP_URL?.trim();
  if (!value) throw new Error("Shop mode cannot start: STOCKVIA_SHOP_URL is missing. Set it to the shop's https:// address.");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Shop mode cannot start: STOCKVIA_SHOP_URL must be the shop's https:// address.");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("Shop mode cannot start: STOCKVIA_SHOP_URL must be the shop's https:// address.");
}

/** The shop page's own origin: STOCKVIA_SHOP_URL's, or on a local run without it http://localhost:<PORT>. */
export function shopOriginFrom(env: Env = process.env): string {
  const value = env.STOCKVIA_SHOP_URL?.trim();
  if (value) return new URL(value).origin;
  if (production(env)) throw new Error("STOCKVIA_SHOP_URL is missing: set it to the shop's https:// address.");
  return `http://localhost:${env.PORT?.trim() || "3000"}`;
}

