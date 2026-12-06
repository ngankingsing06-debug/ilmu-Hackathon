/**
 * Manage → Connections (ADR-0012; pic/stockvia-shop-5-negotiation.png, screen 28): every outside service
 * the shop uses, connected or not, and what the stand-in does until it is. Read from the server's
 * environment; only names of missing settings are shown, never a value.
 */
import { connectionsFromEnv, type ConnectionStatus, type Deps, type Env } from "../connections/index.js";
import { quoteReaderFromEnv } from "../quote-reader/ilmu.js";
import { standInQuoteReader } from "../quote-reader/mock.js";

export interface ConnectionRow {
  label: string;
  state: ConnectionStatus["state"];
  until: string | null;
  missing: string[];
}

export function connectionsPage(env: Env): ConnectionRow[] {
  const rows: ConnectionRow[] = connectionsFromEnv(env).status.map(({ label, state, until, missing }) => ({ label, state, until, missing }));
  const ilmu = quoteReaderFromEnv(env, standInQuoteReader()).using === "ilmu";
  // ILMU reads Supplier replies (quote-reader); it sits second, as on the design.
  rows.splice(1, 0, {
    label: "ILMU (reading replies)",
    state: ilmu ? "connected" : "not-yet",
    until: ilmu ? null : "Until then: you type the prices from each reply.",
    missing: [],
  });
  return rows;
}

/** Where Telegram posts the bot's updates (src/app/api/hooks/telegram/route.ts). */
export const TELEGRAM_WEBHOOK_PATH = "/api/hooks/telegram";

/**
 * Points the shop's bot at `<origin>/api/hooks/telegram` with the shop's webhook secret (Telegram's
 * setWebhook). Run once the bot's keys are set: `npm run telegram:webhook -- --url https://<shop>`.
 */
export async function registerTelegramWebhook(env: Env, origin: string, deps: Deps = {}): Promise<{ ok: true; url: string } | { ok: false; reason: string }> {
  const messaging = connectionsFromEnv(env, deps).messaging;
  if (messaging.startLink("probe") === null) return { ok: false, reason: "Telegram is not connected" };
  let url: URL;
  try {
    url = new URL(TELEGRAM_WEBHOOK_PATH, origin);
  } catch {
    return { ok: false, reason: "Telegram calls only an https:// address" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "Telegram calls only an https:// address" };
  const set = await messaging.setWebhook(url.toString());
  return set.ok ? { ok: true, url: url.toString() } : set;
}
