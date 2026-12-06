/**
 * `npm run telegram:webhook -- --url https://shop.example`: points the shop's Telegram bot at the shop's
 * webhook (`/api/hooks/telegram`) with TELEGRAM_WEBHOOK_SECRET, so Telegram sends every Supplier message
 * there with that secret (ADR-0012, ticket real-shop/05). Run once after setting TELEGRAM_BOT_TOKEN,
 * TELEGRAM_BOT_USERNAME and TELEGRAM_WEBHOOK_SECRET (the same values as the deployed app), and again if the
 * shop's address or the secret changes. Prints nothing secret.
 */
import { registerTelegramWebhook } from "../src/packages/screens/connections.js";

const args = process.argv.slice(2);
const at = args.indexOf("--url");
const origin = at >= 0 ? args[at + 1] : args.find((a) => a.startsWith("--url="))?.slice(6);
if (!origin) {
  console.error("Usage: npm run telegram:webhook -- --url https://<the shop's address>");
  process.exit(1);
}
const result = await registerTelegramWebhook(process.env, origin);
if (!result.ok) {
  console.error(`Not registered: ${result.reason}`);
  process.exit(1);
}
console.log(`Telegram now sends the bot's messages to ${result.url}.`);
