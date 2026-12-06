// Every adapter with a webhook checks its secret or signature first: a forged request is refused,
// a genuine one is read. Signatures are computed here from the services' documented recipes.
import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { connectionsFromEnv } from "../index.js";

const hook = (headers: Record<string, string>, rawBody: string, path = "/api/hooks/x") => ({ headers: new Headers(headers), rawBody, path });

describe("Telegram webhook: X-Telegram-Bot-Api-Secret-Token", () => {
  const c = connectionsFromEnv({ TELEGRAM_BOT_TOKEN: "123:ABC", TELEGRAM_BOT_USERNAME: "kedai_bot", TELEGRAM_WEBHOOK_SECRET: "s3cret_token-1" });
  const update = JSON.stringify({ update_id: 9001, message: { message_id: 5, chat: { id: 555 }, from: { first_name: "Ah Seng" }, text: "/start SUPB" } });

  test("the right secret: the message is read, with the start code", () => {
    expect(c.messaging.verifyWebhook(hook({ "X-Telegram-Bot-Api-Secret-Token": "s3cret_token-1" }, update))).toEqual({
      ok: true,
      event: { updateId: 9001, chatId: "555", messageId: "5", text: "/start SUPB", startCode: "SUPB", from: "Ah Seng", sentAt: null, files: [] },
    });
  });

  test.each([
    ["no header", {}],
    ["a wrong secret", { "X-Telegram-Bot-Api-Secret-Token": "s3cret_token-2" }],
    ["an empty secret", { "X-Telegram-Bot-Api-Secret-Token": "" }],
  ])("%s is refused", (_name, headers) => {
    expect(c.messaging.verifyWebhook(hook(headers, update))).toEqual({ ok: false, reason: "Telegram secret token is missing or wrong" });
  });
});

describe("Lalamove webhook: apiKey and HMAC-SHA256 signature in the body [recipe unverified]", () => {
  const c = connectionsFromEnv({ LALAMOVE_API_KEY: "pk_test_abc", LALAMOVE_API_SECRET: "sk_test_xyz" });
  const data = { order: { orderId: "O1", status: "PICKED_UP" } };
  const signed = (secret: string, path = "/api/hooks/lalamove", apiKey = "pk_test_abc") =>
    JSON.stringify({
      apiKey, timestamp: 1764820800, eventId: "E1", eventType: "ORDER_STATUS_CHANGED", eventVersion: "v3", data,
      signature: createHmac("sha256", secret).update(`1764820800\r\nPOST\r\n${path}\r\n\r\n${JSON.stringify(data)}`).digest("hex"),
    });

  test("signed with the shop's secret on this path: the order event is read", () => {
    expect(c.transport.verifyWebhook(hook({}, signed("sk_test_xyz"), "/api/hooks/lalamove"))).toEqual({
      ok: true, event: { eventId: "E1", eventType: "ORDER_STATUS_CHANGED", orderId: "O1", status: "PICKED_UP", data },
    });
  });

  test.each([
    ["another secret", signed("sk_test_other")],
    ["another path", signed("sk_test_xyz", "/elsewhere")],
    ["another account's key", signed("sk_test_xyz", "/api/hooks/lalamove", "pk_test_other")],
    ["a changed body", signed("sk_test_xyz").replace("PICKED_UP", "COMPLETED")],
    ["no signature", JSON.stringify({ apiKey: "pk_test_abc", timestamp: 1, data })],
  ])("%s is refused", (_name, body) => {
    expect(c.transport.verifyWebhook(hook({}, body, "/api/hooks/lalamove"))).toEqual({ ok: false, reason: "Lalamove webhook signature is missing or wrong" });
  });
});

describe("Billplz Payment Order callback: HMAC-SHA512 checksum with the X Signature key", () => {
  const c = connectionsFromEnv({ BILLPLZ_API_KEY: "k", BILLPLZ_X_SIGNATURE_KEY: "xsig-1", BILLPLZ_PAYMENT_ORDER_COLLECTION_ID: "poc-1" });
  const fields = { id: "po-9", payment_order_collection_id: "poc-1", bank_code: "MBBEMYKL", bank_account_number: "1234567890", name: "Supplier B", status: "completed", total: "33470", reference_id: "PO-0413", epoch: "1764820800" };
  // Billplz: id + bank_account_number + status + total + reference_id + epoch, no separator.
  const checksum = (key: string, f = fields) => createHmac("sha512", key).update(`${f.id}${f.bank_account_number}${f.status}${f.total}${f.reference_id}${f.epoch}`).digest("hex");

  test("a genuine callback (JSON or form) is read, the amount in RM", () => {
    const event = { id: "po-9", status: "completed", amount: 334.7, reference: "PO-0413" };
    expect(c.payout.verifyWebhook(hook({ "content-type": "application/json" }, JSON.stringify({ ...fields, checksum: checksum("xsig-1") })))).toEqual({ ok: true, event });
    expect(c.payout.verifyWebhook(hook({ "content-type": "application/x-www-form-urlencoded" }, new URLSearchParams({ ...fields, checksum: checksum("xsig-1") }).toString()))).toEqual({ ok: true, event });
  });

  test.each([
    ["another key", JSON.stringify({ ...fields, checksum: checksum("xsig-2") })],
    ["a raised total", JSON.stringify({ ...fields, total: "99900", checksum: checksum("xsig-1") })],
    ["no checksum", JSON.stringify(fields)],
  ])("%s is refused", (_name, body) => {
    expect(c.payout.verifyWebhook(hook({ "content-type": "application/json" }, body))).toEqual({ ok: false, reason: "Billplz checksum is missing or wrong" });
  });
});

describe("HitPay webhook: Hitpay-Signature = hex HMAC-SHA256 of the raw body with the endpoint's salt", () => {
  const c = connectionsFromEnv({ HITPAY_API_KEY: "hp-key", HITPAY_WEBHOOK_SALT: "hp-salt" });
  const raw = JSON.stringify({ id: "pr-1", status: "completed", amount: "42.50", currency: "myr", reference_number: "W-1001", payments: [{ id: "pay-1", payment_type: "DuitNow" }] });
  const sign = (salt: string, body = raw) => createHmac("sha256", salt).update(body).digest("hex");

  test("a genuine webhook is read", () => {
    expect(c.payment.verifyWebhook(hook({ "Hitpay-Signature": sign("hp-salt"), "Hitpay-Event-Type": "completed" }, raw))).toEqual({
      ok: true, event: { requestId: "pr-1", status: "completed", amount: 42.5, currency: "MYR", reference: "W-1001", eventType: "completed", paymentId: "pay-1", method: "duitnow" },
    });
  });

  test("the older form with the payment at the top level is read the same way", () => {
    const old = JSON.stringify({ payment_request_id: "pr-2", payment_id: "pay-2", payment_type: "fpx", status: "completed", amount: "10.00", currency: "MYR", reference_number: "SV-1" });
    expect(c.payment.verifyWebhook(hook({ "Hitpay-Signature": sign("hp-salt", old) }, old))).toMatchObject({ ok: true, event: { requestId: "pr-2", paymentId: "pay-2", method: "fpx", amount: 10 } });
  });

  test.each([
    ["no signature", {}, raw],
    ["another salt", { "Hitpay-Signature": sign("other-salt") }, raw],
    ["a changed amount", { "Hitpay-Signature": sign("hp-salt") }, raw.replace("42.50", "0.50")],
    ["the same JSON re-serialised differently", { "Hitpay-Signature": sign("hp-salt") }, JSON.stringify(JSON.parse(raw), null, 1)],
  ])("%s is refused", (_name, headers, body) => {
    expect(c.payment.verifyWebhook(hook(headers, body))).toEqual({ ok: false, reason: "HitPay signature is missing or wrong" });
  });
});
