// The in-memory adapters other packages' tests use: same ports, no network, every call recorded,
// answers scriptable, and a webhook accepted only with the test's own secret.
import { describe, expect, test } from "vitest";
import { memoryConnections } from "../memory.js";

describe("in-memory connections", () => {
  test("record every call in order, with default answers", async () => {
    const c = memoryConnections();
    expect(await c.messaging.send({ name: "Supplier B", telegramChatId: "555" }, "Hi")).toEqual({ kind: "sent", channel: "telegram", messageId: "m1" });
    expect(await c.payout.pay({ supplier: "B", bankCode: "X", accountNumber: "1", accountName: "B", amount: 10, reference: "PO-1", description: "d" })).toEqual({ kind: "submitted", id: "po1", status: "processing" });
    expect(c.calls).toEqual([
      { port: "messaging", method: "send", args: [{ name: "Supplier B", telegramChatId: "555" }, "Hi"] },
      { port: "payout", method: "pay", args: [{ supplier: "B", bankCode: "X", accountNumber: "1", accountName: "B", amount: 10, reference: "PO-1", description: "d" }] },
    ]);
  });

  test("answer what the test scripts, e.g. a stand-in's manual step", async () => {
    const c = memoryConnections({ quote: { kind: "manual", instructions: "Book it yourself" } });
    expect(await c.transport.quote({ pickup: { address: "A" }, dropoff: { address: "B" }, serviceType: "CAR" })).toEqual({ kind: "manual", instructions: "Book it yourself" });
  });

  test("accept a webhook only with the memory secret", () => {
    const c = memoryConnections();
    const body = JSON.stringify({ requestId: "pr-1", status: "completed", amount: 10, currency: "MYR", reference: "W-1", eventType: "completed" });
    expect(c.payment.verifyWebhook({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: body })).toEqual({ ok: true, event: JSON.parse(body) });
    expect(c.payment.verifyWebhook({ headers: new Headers({ "x-memory-secret": "guess" }), rawBody: body })).toEqual({ ok: false, reason: "memory webhook secret is missing or wrong" });
  });
});
