/**
 * Local testing only: `npm run telegram:poll -- [--port 3000]` asks Telegram for the bot's new messages
 * (getUpdates, long polling) and hands each one to the local app's webhook (`/api/hooks/telegram`) with
 * TELEGRAM_WEBHOOK_SECRET, exactly as Telegram would after `npm run telegram:webhook`. It lets the team
 * try the Telegram negotiation on a laptop before the shop has a public https address.
 *
 * Telegram allows getUpdates only while no webhook is set; the script stops and says so if one is.
 * The app must run in shop mode (`STOCKVIA_MODE=shop`) on the given port. Reads TELEGRAM_BOT_TOKEN and
 * TELEGRAM_WEBHOOK_SECRET from the environment or app/.env.local; never prints either.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
};

function fromEnvFile(): Record<string, string> {
  const file = path.resolve(import.meta.dirname, "..", ".env.local");
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim()]),
  );
}

const file = fromEnvFile();
const token = process.env.TELEGRAM_BOT_TOKEN ?? file.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? file.TELEGRAM_WEBHOOK_SECRET;
const port = Number(flag("port") ?? process.env.PORT ?? 3000);
if (!token || !secret) {
  console.error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET (app/.env.local) first.");
  process.exit(1);
}
const api = (method: string) => `https://api.telegram.org/bot${token}/${method}`;
const hook = `http://127.0.0.1:${port}/api/hooks/telegram`;
/** Never show the token, even inside an error. */
const safe = (text: string) => text.split(token).join("<token>");

type Update = { update_id: number; message?: { from?: { username?: string; first_name?: string }; text?: string } };

async function telegram<T>(method: string, params: Record<string, unknown>): Promise<T> {
  const response = await fetch(api(method), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(40_000),
  });
  const body = (await response.json()) as { ok: boolean; result?: T; description?: string };
  if (!body.ok) throw new Error(`${method}: ${body.description ?? response.status}`);
  return body.result as T;
}

const webhook = await telegram<{ url: string }>("getWebhookInfo", {});
if (webhook.url) {
  console.error("This bot has a webhook set (the deployed shop receives its messages), so getUpdates is not allowed. Stop.");
  process.exit(1);
}
console.log(`Polling @${(await telegram<{ username: string }>("getMe", {})).username} → ${hook} (Ctrl + C to stop)`);

let offset = 0;
for (;;) {
  let updates: Update[];
  try {
    updates = await telegram<Update[]>("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] });
  } catch (error) {
    console.error(safe(`Telegram: ${(error as Error).message}; retrying in 5 s`));
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    continue;
  }
  for (const update of updates) {
    const from = update.message?.from?.username ?? update.message?.from?.first_name ?? "?";
    try {
      const response = await fetch(hook, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
        body: JSON.stringify(update),
      });
      console.log(`update ${update.update_id} from ${from}: app answered ${response.status}`);
      // Like Telegram: anything but 2xx is offered again on the next poll; 401 means the secrets differ.
      if (!response.ok && response.status !== 401) break;
    } catch {
      console.error(`The app is not answering on ${hook}: start it in shop mode, then this resumes.`);
      break;
    }
    offset = update.update_id + 1;
  }
}
