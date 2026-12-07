// Manage → Connections (pic/stockvia-shop-5-negotiation.png, screen 28): each outside service as
// connected or not, and what happens until it is. Read from the server's environment, never showing a key.
import { describe, expect, test } from "vitest";
import { recordingFetch } from "../../connections/recording-fetch.js";
import { connectionsPage, registerTelegramWebhook } from "../connections.js";

describe("the Connections page", () => {
  test("with no keys, every service is not connected yet and says what happens until then", () => {
    expect(connectionsPage({}).map((row) => [row.label, row.state, row.until])).toEqual([
      ["Telegram (Suppliers)", "not-yet", "Until then: Stockvia prepares each message and you send it on WhatsApp."],
      ["ILMU (reading replies)", "not-yet", "Until then: you type the prices from each reply."],
      ["WhatsApp Business (Suppliers)", "not-yet", "Until then: Stockvia cannot send on WhatsApp itself; you send the prepared message."],
      ["Lalamove (transport)", "not-yet", "Until then: you book Lalamove in its app and tap Booked."],
      ["Billplz (paying Suppliers)", "not-yet", "Until then: you pay in your bank app and tap Paid."],
      ["HitPay (customers paying)", "not-yet", "Until then: pickup and door delivery, paid in person."],
      ["EasyParcel (couriers)", "not-yet", "Until then: no courier option on the shop page."],
      ["Google Maps (address lookup)", "not-yet", "Until then: no Lalamove option on the shop page."],
    ]);
  });

  test("keys set: connected, or test for sandbox keys; a half-set service names what is missing, never a value", () => {
    const rows = connectionsPage({
      ILMU_API_KEY: "ilmu-secret-key",
      LALAMOVE_API_KEY: "pk_test_1", LALAMOVE_API_SECRET: "sk_test_1",
      BILLPLZ_API_KEY: "billplz-secret-key",
    });
    const by = (label: string) => rows.find((r) => r.label === label)!;
    expect(by("ILMU (reading replies)")).toMatchObject({ state: "connected", until: null });
    expect(by("Lalamove (transport)")).toMatchObject({ state: "test", until: null });
    expect(by("Billplz (paying Suppliers)")).toMatchObject({ state: "incomplete", missing: ["BILLPLZ_X_SIGNATURE_KEY", "BILLPLZ_PAYMENT_ORDER_COLLECTION_ID"] });
    expect(JSON.stringify(rows)).not.toMatch(/secret-key|sk_test_1|pk_test_1/);
  });
});

describe("registering the shop's Telegram webhook (scripts/telegram-webhook.ts, ticket real-shop/05)", () => {
  const TELEGRAM = { TELEGRAM_BOT_TOKEN: "123:ABC", TELEGRAM_BOT_USERNAME: "kedai_bot", TELEGRAM_WEBHOOK_SECRET: "s3cret_token-1" };

  test("points the bot at the shop's webhook with the shop's secret", async () => {
    const http = recordingFetch({ json: { ok: true, result: true } });
    expect(await registerTelegramWebhook(TELEGRAM, "https://shop.example", { fetch: http.fetch })).toEqual({ ok: true, url: "https://shop.example/api/hooks/telegram" });
    expect(http.calls.map((c) => c.url)).toEqual(["https://api.telegram.org/bot123:ABC/setWebhook"]);
    expect(JSON.parse(http.calls[0]!.body)).toMatchObject({ url: "https://shop.example/api/hooks/telegram", secret_token: "s3cret_token-1" });
  });

  test("refuses without the bot's keys, or an address Telegram will not call, and calls nothing", async () => {
    const http = recordingFetch();
    expect(await registerTelegramWebhook({}, "https://shop.example", { fetch: http.fetch })).toEqual({ ok: false, reason: "Telegram is not connected" });
    expect(await registerTelegramWebhook(TELEGRAM, "http://localhost:3000", { fetch: http.fetch })).toEqual({ ok: false, reason: "Telegram calls only an https:// address" });
    expect(http.calls).toEqual([]);
  });
});
