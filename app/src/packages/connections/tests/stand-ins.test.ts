// With no keys set, every port is its honest stand-in: it does the manual version of the step and
// says so, and the Connections list says the service is not connected yet (ADR-0012).
import { describe, expect, test } from "vitest";
import { connectionsFromEnv } from "../index.js";

const NOTHING_SENT = (async () => {
  throw new Error("a stand-in must never call the network");
}) as unknown as typeof fetch;

describe("with no keys set", () => {
  const c = connectionsFromEnv({}, { fetch: NOTHING_SENT });

  test("the Connections list shows every service as not connected, with what happens until it is", () => {
    expect(c.status.map((s) => [s.service, s.state])).toEqual([
      ["telegram", "not-yet"],
      ["whatsapp", "not-yet"],
      ["lalamove", "not-yet"],
      ["billplz", "not-yet"],
      ["hitpay", "not-yet"],
      ["easyparcel", "not-yet"],
      ["geocoder", "not-yet"],
    ]);
    expect(c.status.find((s) => s.service === "billplz")!.until).toBe("Until then: you pay in your bank app and tap Paid.");
    expect(c.status.find((s) => s.service === "telegram")!.until).toBe("Until then: messages to Suppliers wait here, and none goes on WhatsApp.");
    for (const s of c.status) expect(s.missing).toEqual([]);
  });

  test("Supplier messaging prepares the message with a wa.me link instead of sending it", async () => {
    const result = await c.messaging.send({ name: "Supplier B", whatsapp: "60123456789", telegramChatId: "555" }, "Price for 24 butter?");
    expect(result).toEqual({
      kind: "prepared",
      channel: "whatsapp",
      text: "Price for 24 butter?",
      link: "https://wa.me/60123456789?text=Price%20for%2024%20butter%3F",
      why: "Telegram is not connected: send it from your WhatsApp.",
    });
    expect(c.messaging.startLink("SUPB")).toBeNull();
  });

  test("a Supplier with no WhatsApp number cannot be messaged, and the reason says so", async () => {
    expect(await c.messaging.send({ name: "Supplier C" }, "Hi")).toEqual({ kind: "failed", reason: "Supplier C has no WhatsApp number" });
  });

  test("transport asks the Owner to book in the Lalamove app", async () => {
    const trip = { pickup: { address: "Supplier A, Jalan Ipoh" }, dropoff: { address: "the shop, SS2" }, serviceType: "CAR" };
    expect(await c.transport.quote(trip)).toEqual({
      kind: "manual",
      instructions: "Book a Lalamove in your app: pickup Supplier A, Jalan Ipoh, drop the shop, SS2, then tap Booked.",
    });
  });

  test("paying a Supplier is one payment in the Owner's bank app", async () => {
    const result = await c.payout.pay({
      supplier: "Supplier B", bankCode: "MBBEMYKL", accountNumber: "1234567890", accountName: "Supplier B Sdn Bhd",
      amount: 334.7, reference: "PO-0413", description: "Order 0413",
    });
    expect(result).toEqual({ kind: "manual", instructions: "Pay RM 334.70 to Supplier B in your bank app (reference PO-0413), then tap Paid." });
  });

  test("customer payment, courier rates and address lookup each say what is done by hand", async () => {
    const pay = await c.payment.createRequest({ amount: 42.5, currency: "MYR", reference: "W-1001", redirectUrl: "https://shop.example/return" });
    expect(pay).toEqual({ kind: "manual", instructions: "Online payment is not connected: the customer pays at pickup or at the door, and you mark the order paid." });
    expect(await c.payment.status("abc")).toEqual(pay);
    expect(await c.carriers.rates({ fromPostcode: "47300", toPostcode: "10200", weightKg: 2 })).toEqual({
      kind: "manual",
      instructions: "Courier prices are not connected: offer pickup or your own delivery.",
    });
    expect(await c.geocoder.geocode("12 Jalan SS2/24, Petaling Jaya")).toEqual({
      kind: "manual",
      instructions: "Address lookup is not connected: Lalamove prices need the pin from Google Maps.",
    });
  });

  test("no stand-in accepts a webhook", () => {
    const request = { headers: new Headers({ "x-telegram-bot-api-secret-token": "" }), rawBody: "{}", path: "/api/hooks/x" };
    for (const port of [c.messaging, c.transport, c.payout, c.payment]) {
      expect(port.verifyWebhook(request)).toEqual({ ok: false, reason: expect.stringContaining("not connected") });
    }
  });
});
