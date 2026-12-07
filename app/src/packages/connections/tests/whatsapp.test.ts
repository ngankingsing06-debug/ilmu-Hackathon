// WhatsApp Business (Cloud API) behind the Supplier messaging port (ticket real-shop/19; research
// 2026-12-01-whatsapp-cloud-api.md, 2026-12-04-supplier-messaging-and-payouts.md §1). Chosen only when every key
// is set; its webhook is refused unless X-Hub-Signature-256 is the HMAC-SHA256 of the raw body with the app secret.
// No test reaches Meta: a recording HTTP stub answers.
import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { connectionsFromEnv, whatsappChallenge } from "../index.js";
import { recordingFetch } from "./http-stub.js";

const WHATSAPP = {
  WHATSAPP_TOKEN: "EAAG-token", WHATSAPP_PHONE_NUMBER_ID: "106540352242922", WHATSAPP_APP_SECRET: "app-secret-1",
  WHATSAPP_VERIFY_TOKEN: "verify-me", WHATSAPP_TEMPLATE: "supplier_message",
};
const TELEGRAM = { TELEGRAM_BOT_TOKEN: "123:ABC", TELEGRAM_BOT_USERNAME: "kedai_bot", TELEGRAM_WEBHOOK_SECRET: "s3cret_token-1" };
const NOW = new Date("2026-12-07T01:00:00Z");

const inbound = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ id: "WABA", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { display_phone_number: "60111111111", phone_number_id: "106540352242922" },
    contacts: [{ profile: { name: "Ah Seng" }, wa_id: "60111000002" }],
    messages: [{ from: "60111000002", id: "wamid.HBgLNjAxMTEwMDAwMDIVAgASGBQzQUVCNTk1", timestamp: "1765069200", type: "text", text: { body: "Butter 8.70, Thu can" } }],
  } }] }],
});
const sign = (secret: string, body = inbound) => `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;
const hook = (headers: Record<string, string>, rawBody = inbound) => ({ headers: new Headers(headers), rawBody, path: "/api/hooks/whatsapp" });

describe("chosen only when its keys are set", () => {
  test("no keys: not connected, and Supplier messages stay prepared for the Owner's own WhatsApp", async () => {
    const http = recordingFetch();
    const c = connectionsFromEnv({}, { fetch: http.fetch });
    expect(c.status.find((s) => s.service === "whatsapp")).toMatchObject({ state: "not-yet", missing: [] });
    expect(await c.messaging.send({ name: "Supplier C", whatsapp: "60111000003" }, "Hi")).toMatchObject({ kind: "prepared" });
    expect(c.messaging.verifyWebhook(hook({ "X-Hub-Signature-256": sign("app-secret-1") }))).toMatchObject({ ok: false });
    expect(http.calls).toHaveLength(0);
  });

  test("some keys: the stand-in still runs, and the missing names are listed (never values)", async () => {
    const http = recordingFetch();
    const c = connectionsFromEnv({ WHATSAPP_TOKEN: "EAAG-token", WHATSAPP_APP_SECRET: "app-secret-1" }, { fetch: http.fetch });
    expect(c.status.find((s) => s.service === "whatsapp")).toMatchObject({
      state: "incomplete", missing: ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_TEMPLATE"],
    });
    expect(await c.messaging.send({ name: "Supplier C", whatsapp: "60111000003" }, "Hi")).toMatchObject({ kind: "prepared" });
    expect(http.calls).toHaveLength(0);
  });

  test("every key: the first message outside the 24-hour window goes as the approved template", async () => {
    const http = recordingFetch({ json: { messaging_product: "whatsapp", messages: [{ id: "wamid.OUT1" }] } });
    const c = connectionsFromEnv(WHATSAPP, { fetch: http.fetch, now: () => NOW });
    expect(c.status.find((s) => s.service === "whatsapp")).toMatchObject({ state: "connected", until: null });
    const result = await c.messaging.send({ name: "Supplier C", whatsapp: "60111000003" }, "Hello Supplier C,\n\nCould you quote us?\n\n- Butter 250 g: 24 pcs");
    expect(result).toEqual({ kind: "sent", channel: "whatsapp", messageId: "wamid.OUT1" });
    expect(http.calls[0]).toMatchObject({ url: "https://graph.facebook.com/v21.0/106540352242922/messages", method: "POST" });
    expect(http.calls[0]!.headers.authorization).toBe("Bearer EAAG-token");
    expect(JSON.parse(http.calls[0]!.body)).toEqual({
      messaging_product: "whatsapp", to: "60111000003", type: "template",
      template: { name: "supplier_message", language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: "Hello Supplier C, · Could you quote us? · - Butter 250 g: 24 pcs" }] }] },
    });
  });

  test("inside the window (they wrote in the last 24 hours) it goes as plain text", async () => {
    const http = recordingFetch({ json: { messages: [{ id: "wamid.OUT2" }] } });
    const c = connectionsFromEnv(WHATSAPP, { fetch: http.fetch, now: () => NOW });
    await c.messaging.send({ name: "Supplier C", whatsapp: "60111000003", whatsappLastIn: "2026-12-06T09:00:00Z" }, "Counter: RM 9.00?");
    expect(JSON.parse(http.calls[0]!.body)).toEqual({ messaging_product: "whatsapp", to: "60111000003", type: "text", text: { body: "Counter: RM 9.00?" } });
  });

  test("with Telegram too, a Supplier who tapped the Telegram link stays on Telegram", async () => {
    const http = recordingFetch({ json: { ok: true, result: { message_id: 77 } } });
    const c = connectionsFromEnv({ ...WHATSAPP, ...TELEGRAM }, { fetch: http.fetch, now: () => NOW });
    expect(await c.messaging.send({ name: "Supplier B", whatsapp: "60111000002", telegramChatId: "555" }, "Hi")).toEqual({ kind: "sent", channel: "telegram", messageId: "77" });
    expect(http.calls[0]!.url).toContain("api.telegram.org");
    expect(c.messaging.startLink("CODE")).toBe("https://t.me/kedai_bot?start=CODE");
  });

  test("a local number (leading 0) is sent to as 60… (review r1, I-6)", async () => {
    const http = recordingFetch({ json: { messages: [{ id: "wamid.OUT3" }] } });
    const c = connectionsFromEnv(WHATSAPP, { fetch: http.fetch, now: () => NOW });
    await c.messaging.send({ name: "Supplier C", whatsapp: "011-1000 003" }, "Hi");
    expect(JSON.parse(http.calls[0]!.body).to).toBe("60111000003");
  });

  test("a message too long for one template variable is not cut: it is prepared for the Owner (review r1, N-6)", async () => {
    const http = recordingFetch({ json: { messages: [{ id: "wamid.OUT4" }] } });
    const c = connectionsFromEnv(WHATSAPP, { fetch: http.fetch, now: () => NOW });
    const long = Array.from({ length: 80 }, (_, i) => `- Item ${i + 1} 500 g: 24 pcs`).join("\n");
    expect(await c.messaging.send({ name: "Supplier C", whatsapp: "60111000003" }, long)).toMatchObject({ kind: "prepared" });
    expect(http.calls).toHaveLength(0);
  });

  test("Meta refusing the message is a failure that names Meta, never the token", async () => {
    const http = recordingFetch({ status: 400, json: { error: { message: "Template name does not exist in the translation", code: 132001 } } });
    const c = connectionsFromEnv(WHATSAPP, { fetch: http.fetch, now: () => NOW });
    const result = await c.messaging.send({ name: "Supplier C", whatsapp: "60111000003" }, "Hi");
    expect(result).toEqual({ kind: "failed", reason: "WhatsApp refused: Template name does not exist in the translation" });
    expect(JSON.stringify(result)).not.toContain("EAAG-token");
  });
});

describe("its webhook: X-Hub-Signature-256", () => {
  const c = connectionsFromEnv({ ...WHATSAPP, ...TELEGRAM });

  test("signed with the app secret: the Supplier's message is read, by their number", () => {
    const verified = c.messaging.verifyWebhook(hook({ "X-Hub-Signature-256": sign("app-secret-1") }));
    expect(verified).toMatchObject({
      ok: true,
      event: { chatId: "wa:60111000002", messageId: "wamid.HBgLNjAxMTEwMDAwMDIVAgASGBQzQUVCNTk1", text: "Butter 8.70, Thu can", startCode: null, from: "Ah Seng", sentAt: "2025-12-07T01:00:00.000Z", files: [] },
    });
    // One id per message, the same on Meta's retries, never a Telegram update id (those are positive).
    const again = c.messaging.verifyWebhook(hook({ "X-Hub-Signature-256": sign("app-secret-1") }));
    if (!verified.ok || !again.ok) throw new Error("not verified");
    expect(verified.event!.updateId).toBe(again.event!.updateId);
    expect(verified.event!.updateId).toBeLessThan(0);
  });

  test.each([
    ["another secret", { "X-Hub-Signature-256": sign("app-secret-2") }, inbound],
    ["a changed body", { "X-Hub-Signature-256": sign("app-secret-1") }, inbound.replace("8.70", "1.00")],
    ["no sha256= prefix", { "X-Hub-Signature-256": sign("app-secret-1").slice(7) }, inbound],
    ["an empty signature", { "X-Hub-Signature-256": "" }, inbound],
  ])("%s is refused", (_name, headers, body) => {
    expect(c.messaging.verifyWebhook(hook(headers, body))).toEqual({ ok: false, reason: "WhatsApp signature is missing or wrong" });
  });

  test("a batch of two messages gives both, in order (review r1, I-5)", () => {
    const two = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      contacts: [{ profile: { name: "Ah Seng" }, wa_id: "60111000002" }],
      messages: [
        { from: "60111000002", id: "wamid.A", timestamp: "1765069200", type: "text", text: { body: "Butter 8.70" } },
        { from: "60111000002", id: "wamid.B", timestamp: "1765069210", type: "text", text: { body: "Thu can" } },
      ],
    } }] }] });
    const verified = c.messaging.verifyWebhook(hook({ "X-Hub-Signature-256": sign("app-secret-1", two) }, two));
    if (!verified.ok) throw new Error("not verified");
    expect([verified.event, ...(verified.more ?? [])].map((m) => m?.text)).toEqual(["Butter 8.70", "Thu can"]);
  });

  test("a delivery status (no message) is accepted and does nothing", () => {
    const status = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { statuses: [{ id: "wamid.OUT1", status: "delivered" }] } }] }] });
    expect(c.messaging.verifyWebhook(hook({ "X-Hub-Signature-256": sign("app-secret-1", status) }, status))).toEqual({ ok: true, event: null });
  });

  test("Meta's verification handshake echoes the challenge only for the shop's verify token", () => {
    const url = (token: string) => new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "1158201444" });
    expect(whatsappChallenge(WHATSAPP, url("verify-me"))).toBe("1158201444");
    expect(whatsappChallenge(WHATSAPP, url("guess"))).toBeNull();
    expect(whatsappChallenge({}, url(""))).toBeNull();
  });
});
