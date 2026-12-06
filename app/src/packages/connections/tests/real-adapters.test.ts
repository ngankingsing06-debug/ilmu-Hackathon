// With a service's keys set, its real adapter is chosen: checked by what it sends to a recording
// HTTP stub (never the real service), and by the Connections list saying it is connected.
import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { connectionsFromEnv } from "../index.js";
import { recordingFetch } from "./http-stub.js";

const TELEGRAM = { TELEGRAM_BOT_TOKEN: "123:ABC", TELEGRAM_BOT_USERNAME: "kedai_bot", TELEGRAM_WEBHOOK_SECRET: "s3cret_token-1" };

describe("Telegram (Supplier messaging)", () => {
  test("sends to a bound Supplier's chat through the Bot API", async () => {
    const http = recordingFetch({ json: { ok: true, result: { message_id: 77 } } });
    const c = connectionsFromEnv(TELEGRAM, { fetch: http.fetch });
    expect(c.status.find((s) => s.service === "telegram")).toMatchObject({ state: "connected", until: null, missing: [] });

    const result = await c.messaging.send({ name: "Supplier B", whatsapp: "60123456789", telegramChatId: "555" }, "Price for 24 butter?");
    expect(result).toEqual({ kind: "sent", channel: "telegram", messageId: "77" });
    expect(http.calls).toHaveLength(1);
    expect(http.calls[0]).toMatchObject({ url: "https://api.telegram.org/bot123:ABC/sendMessage", method: "POST" });
    expect(JSON.parse(http.calls[0]!.body)).toEqual({ chat_id: "555", text: "Price for 24 butter?" });
  });

  test("a Supplier who has not tapped the link yet gets the prepared WhatsApp message, and nothing is sent", async () => {
    const http = recordingFetch();
    const c = connectionsFromEnv(TELEGRAM, { fetch: http.fetch });
    const result = await c.messaging.send({ name: "Supplier C", whatsapp: "60198765432" }, "Hi");
    expect(result).toMatchObject({ kind: "prepared", why: "Supplier C has not tapped your Telegram link yet: send it from your WhatsApp." });
    expect(http.calls).toHaveLength(0);
  });

  test("gives each Supplier the bot's start link, and sets the webhook with the shop's secret", async () => {
    const http = recordingFetch({ json: { ok: true, result: true } });
    const c = connectionsFromEnv(TELEGRAM, { fetch: http.fetch });
    expect(c.messaging.startLink("SUPB")).toBe("https://t.me/kedai_bot?start=SUPB");
    expect(await c.messaging.setWebhook("https://shop.example/api/hooks/telegram")).toEqual({ ok: true });
    expect(http.calls[0]!.url).toBe("https://api.telegram.org/bot123:ABC/setWebhook");
    expect(JSON.parse(http.calls[0]!.body)).toEqual({ url: "https://shop.example/api/hooks/telegram", secret_token: "s3cret_token-1", allowed_updates: ["message"] });
  });

  test("a refusal from Telegram is a failure that never shows the token", async () => {
    const http = recordingFetch({ status: 403, json: { ok: false, description: "Forbidden: bot was blocked by the user" } });
    const result = await connectionsFromEnv(TELEGRAM, { fetch: http.fetch }).messaging.send({ name: "B", telegramChatId: "1" }, "x");
    expect(result).toEqual({ kind: "failed", reason: "Telegram refused: Forbidden: bot was blocked by the user" });
  });

  test("only some keys set: the stand-in runs and the missing names are listed", () => {
    const c = connectionsFromEnv({ TELEGRAM_BOT_TOKEN: "123:ABC" });
    expect(c.status.find((s) => s.service === "telegram")).toMatchObject({ state: "incomplete", missing: ["TELEGRAM_BOT_USERNAME", "TELEGRAM_WEBHOOK_SECRET"] });
    expect(c.messaging.startLink("X")).toBeNull();
  });
});

const LALAMOVE = { LALAMOVE_API_KEY: "pk_test_abc", LALAMOVE_API_SECRET: "sk_test_xyz" };
const AT = new Date(1_764_820_800_000);
/** Lalamove's documented request signature: hex HMAC-SHA256 of "<ms>\r\n<VERB>\r\n<path>\r\n\r\n<body>" with the secret. */
const lalamoveAuth = (verb: string, path: string, body: string) =>
  `hmac pk_test_abc:${AT.getTime()}:${createHmac("sha256", "sk_test_xyz").update(`${AT.getTime()}\r\n${verb}\r\n${path}\r\n\r\n${body}`).digest("hex")}`;

describe("Lalamove (transport)", () => {
  const trip = {
    pickup: { address: "Supplier A, Jalan Ipoh", lat: 3.1726, lng: 101.6911 },
    dropoff: { address: "the shop, SS2", lat: 3.1179, lng: 101.6215 },
    serviceType: "CAR",
  };

  test("test keys use the sandbox: a signed quotation, then a booking on its stops", async () => {
    const http = recordingFetch(
      { status: 201, json: { data: { quotationId: "Q1", expiresAt: "2026-12-04T05:05:00.00Z", priceBreakdown: { total: "38.00", currency: "MYR" }, distance: { value: "8200", unit: "m" }, stops: [{ stopId: "S1" }, { stopId: "S2" }] } } },
      { status: 201, json: { data: { orderId: "O1", shareLink: "https://share.example/O1" } } },
    );
    const c = connectionsFromEnv(LALAMOVE, { fetch: http.fetch, now: () => AT, requestId: () => "req-1" });
    expect(c.status.find((s) => s.service === "lalamove")).toMatchObject({ state: "test", until: null });

    const quote = await c.transport.quote(trip);
    expect(quote).toEqual({ kind: "quoted", quotationId: "Q1", price: 38, currency: "MYR", expiresAt: "2026-12-04T05:05:00.00Z", distanceM: 8200, stopIds: ["S1", "S2"] });
    const sent = http.calls[0]!;
    expect(sent.url).toBe("https://rest.sandbox.lalamove.com/v3/quotations");
    expect(JSON.parse(sent.body)).toEqual({
      data: {
        serviceType: "CAR", language: "en_MY",
        stops: [{ coordinates: { lat: "3.1726", lng: "101.6911" }, address: "Supplier A, Jalan Ipoh" }, { coordinates: { lat: "3.1179", lng: "101.6215" }, address: "the shop, SS2" }],
      },
    });
    expect(sent.headers).toMatchObject({ authorization: lalamoveAuth("POST", "/v3/quotations", sent.body), market: "MY", "request-id": "req-1" });

    if (quote.kind !== "quoted") throw new Error("expected a quote");
    const booked = await c.transport.book({ quote, sender: { name: "Supplier A", phone: "+60123456789" }, recipient: { name: "Kedai", phone: "+60198765432" }, remarks: "Order 0412" });
    expect(booked).toEqual({ kind: "booked", orderId: "O1", shareLink: "https://share.example/O1" });
    expect(http.calls[1]!.url).toBe("https://rest.sandbox.lalamove.com/v3/orders");
    expect(JSON.parse(http.calls[1]!.body)).toEqual({
      data: { quotationId: "Q1", sender: { stopId: "S1", name: "Supplier A", phone: "+60123456789" }, recipients: [{ stopId: "S2", name: "Kedai", phone: "+60198765432", remarks: "Order 0412" }], isPODEnabled: true },
    });
    expect(http.calls[1]!.headers.authorization).toBe(lalamoveAuth("POST", "/v3/orders", http.calls[1]!.body));
  });

  test("production keys use the production host", async () => {
    const http = recordingFetch({ status: 200, json: { data: { url: "https://shop.example/api/hooks/lalamove" } } });
    const c = connectionsFromEnv({ LALAMOVE_API_KEY: "pk_prod_abc", LALAMOVE_API_SECRET: "sk_prod_xyz" }, { fetch: http.fetch, now: () => AT, requestId: () => "r" });
    expect(c.status.find((s) => s.service === "lalamove")!.state).toBe("connected");
    expect(await c.transport.setWebhook("https://shop.example/api/hooks/lalamove")).toEqual({ ok: true });
    expect(http.calls[0]).toMatchObject({ url: "https://rest.lalamove.com/v3/webhook", method: "PATCH" });
    expect(JSON.parse(http.calls[0]!.body)).toEqual({ data: { url: "https://shop.example/api/hooks/lalamove" } });
  });

  test("a place without coordinates is not quoted", async () => {
    const http = recordingFetch();
    const c = connectionsFromEnv(LALAMOVE, { fetch: http.fetch });
    expect(await c.transport.quote({ ...trip, dropoff: { address: "the shop" } })).toEqual({ kind: "failed", reason: "Lalamove needs the pin of the shop: look the address up first" });
    expect(http.calls).toHaveLength(0);
  });
});

describe("Billplz Payment Order V5 (paying Suppliers)", () => {
  const BILLPLZ = { BILLPLZ_API_KEY: "api-key-1", BILLPLZ_X_SIGNATURE_KEY: "xsig-1", BILLPLZ_PAYMENT_ORDER_COLLECTION_ID: "poc-1", BILLPLZ_SANDBOX: "1" };
  const payout = { supplier: "Supplier B", bankCode: "DUMMYBANKVERIFIED", accountNumber: "1234567890", accountName: "Supplier B Sdn Bhd", amount: 334.7, reference: "PO-0413", description: "Order 0413" };

  test("creates a payment order in cents, signed with the X Signature key, on the sandbox", async () => {
    const http = recordingFetch({ json: { id: "po-9", status: "enquiring", total: 33470 } });
    const c = connectionsFromEnv(BILLPLZ, { fetch: http.fetch, now: () => AT });
    expect(c.status.find((s) => s.service === "billplz")).toMatchObject({ state: "test", until: null });

    expect(await c.payout.pay(payout)).toEqual({ kind: "submitted", id: "po-9", status: "enquiring" });
    const sent = http.calls[0]!;
    expect(sent).toMatchObject({ url: "https://www.billplz-sandbox.com/api/v5/payment_orders", method: "POST" });
    expect(sent.headers.authorization).toBe(`Basic ${Buffer.from("api-key-1:").toString("base64")}`);
    const epoch = String(AT.getTime() / 1000);
    expect(Object.fromEntries(new URLSearchParams(sent.body))).toEqual({
      payment_order_collection_id: "poc-1", bank_code: "DUMMYBANKVERIFIED", bank_account_number: "1234567890", name: "Supplier B Sdn Bhd",
      description: "Order 0413", total: "33470", reference_id: "PO-0413", epoch,
      // Billplz: HMAC-SHA512 of payment_order_collection_id + bank_account_number + total + epoch.
      checksum: createHmac("sha512", "xsig-1").update(`poc-11234567890${"33470"}${epoch}`).digest("hex"),
    });
  });

  test("without the sandbox flag it is the live host", async () => {
    const http = recordingFetch({ status: 422, json: { error: { type: "Payment Order", message: ["You do not have enough payments"] } } });
    const c = connectionsFromEnv({ ...BILLPLZ, BILLPLZ_SANDBOX: "" }, { fetch: http.fetch, now: () => AT });
    expect(c.status.find((s) => s.service === "billplz")!.state).toBe("connected");
    expect(await c.payout.pay(payout)).toEqual({ kind: "failed", reason: "Billplz refused: You do not have enough payments" });
    expect(http.calls[0]!.url).toBe("https://www.billplz.com/api/v5/payment_orders");
  });
});

describe("HitPay (customers paying)", () => {
  const HITPAY = { HITPAY_API_KEY: "hp-key", HITPAY_WEBHOOK_SALT: "hp-salt", HITPAY_SANDBOX: "true" };

  test("creates a payment request on the sandbox with the business key, then reads its status", async () => {
    const http = recordingFetch(
      { status: 201, json: { id: "pr-1", url: "https://securecheckout.sandbox.hit-pay.com/pr-1", status: "pending" } },
      { json: { id: "pr-1", status: "completed", amount: "42.50", currency: "myr", reference_number: "W-1001", payments: [{ id: "pay-1", payment_type: "card", amount: "42.50" }] } },
    );
    const c = connectionsFromEnv(HITPAY, { fetch: http.fetch });
    expect(c.status.find((s) => s.service === "hitpay")).toMatchObject({ state: "test", until: null });

    const created = await c.payment.createRequest({
      amount: 42.5, currency: "MYR", reference: "W-1001", redirectUrl: "https://shop.example/return?n=abc", expiresAfterMinutes: 30, paymentMethods: ["card", "fpx"],
    });
    expect(created).toEqual({ kind: "checkout", id: "pr-1", url: "https://securecheckout.sandbox.hit-pay.com/pr-1", status: "pending" });
    const sent = http.calls[0]!;
    expect(sent).toMatchObject({ url: "https://api.sandbox.hit-pay.com/v1/payment-requests", method: "POST" });
    expect(sent.headers).toMatchObject({ "x-business-api-key": "hp-key", "content-type": "application/x-www-form-urlencoded", "x-requested-with": "XMLHttpRequest" });
    const form = new URLSearchParams(sent.body);
    expect([form.get("amount"), form.get("currency"), form.get("reference_number"), form.get("redirect_url"), form.get("expires_after")]).toEqual(["42.50", "MYR", "W-1001", "https://shop.example/return?n=abc", "30 minutes"]);
    expect(form.getAll("payment_methods[]")).toEqual(["card", "fpx"]);

    // The payment inside it (ticket 12): its id makes a repeat recognisable, its type decides how a refund is made.
    expect(await c.payment.status("pr-1")).toEqual({ kind: "status", id: "pr-1", status: "completed", amount: 42.5, currency: "MYR", reference: "W-1001", paymentId: "pay-1", method: "card" });
    expect(http.calls[1]).toMatchObject({ url: "https://api.sandbox.hit-pay.com/v1/payment-requests/pr-1", method: "GET" });
  });

  test("live keys use the live host", async () => {
    const http = recordingFetch({ status: 201, json: { id: "pr-2", url: "https://securecheckout.hit-pay.com/pr-2", status: "pending" } });
    const c = connectionsFromEnv({ HITPAY_API_KEY: "hp-key", HITPAY_WEBHOOK_SALT: "hp-salt" }, { fetch: http.fetch });
    expect(c.status.find((s) => s.service === "hitpay")!.state).toBe("connected");
    await c.payment.createRequest({ amount: 10, currency: "MYR", reference: "W-2", redirectUrl: "https://shop.example/r" });
    expect(http.calls[0]!.url).toBe("https://api.hit-pay.com/v1/payment-requests");
  });
});

describe("EasyParcel (courier rates)", () => {
  const EASYPARCEL = { EASYPARCEL_CLIENT_ID: "ep-id", EASYPARCEL_CLIENT_SECRET: "ep-secret", EASYPARCEL_REFRESH_TOKEN: "ep-refresh" };
  const quotations = {
    data: [{ quotations: [
      { courier: { service_id: "EP-CS0I", service_name: "Next Day", courier_name: "City-Link" }, delivery_duration: null, pricing: { currency: "MYR", total_amount: "8.50" } },
      { courier: { service_id: "EP-CS0J", service_name: "Standard", courier_name: "J&T" }, delivery_duration: "1-2 working days", pricing: { currency: "MYR", total_amount: 7.2 } },
    ] }],
  };

  test("gets an access token from the refresh token once, then asks for rates by postcode and weight", async () => {
    const http = recordingFetch({ json: { access_token: "at-1", expires_in: 3600 } }, { json: quotations }, { json: quotations });
    const c = connectionsFromEnv(EASYPARCEL, { fetch: http.fetch, now: () => AT });
    expect(c.status.find((s) => s.service === "easyparcel")).toMatchObject({ state: "connected", until: null });

    const parcel = { fromPostcode: "47300", toPostcode: "10200", weightKg: 2 };
    expect(await c.carriers.rates(parcel)).toEqual({ kind: "rates", rates: [
      { courier: "City-Link", service: "Next Day", serviceId: "EP-CS0I", price: 8.5, currency: "MYR", duration: null },
      { courier: "J&T", service: "Standard", serviceId: "EP-CS0J", price: 7.2, currency: "MYR", duration: "1-2 working days" },
    ] });
    const [token, rates] = http.calls;
    expect(token).toMatchObject({ url: "https://api.easyparcel.com/oauth/token", method: "POST" });
    expect(token!.headers.authorization).toBe(`Basic ${Buffer.from("ep-id:ep-secret").toString("base64")}`);
    expect(Object.fromEntries(new URLSearchParams(token!.body))).toEqual({ grant_type: "refresh_token", refresh_token: "ep-refresh" });
    expect(rates).toMatchObject({ url: "https://api.easyparcel.com/open_api/2026-09/shipment/quotations", method: "POST" });
    expect(rates!.headers.authorization).toBe("Bearer at-1");
    expect(JSON.parse(rates!.body)).toEqual({ shipment: [{ sender: { postcode: "47300", country: "MY" }, receiver: { postcode: "10200", country: "MY" }, weight: 2 }] });

    await c.carriers.rates(parcel);
    expect(http.calls.map((x) => x.url)).toEqual([token!.url, rates!.url, rates!.url]);
  });
});

describe("Google Maps geocoding (address lookup)", () => {
  test("looks an address up in Malaysia; no result is not-found; a refusal never shows the key", async () => {
    const http = recordingFetch(
      { json: { status: "OK", results: [{ formatted_address: "12, Jalan SS 2/24, 47300 Petaling Jaya", geometry: { location: { lat: 3.1179, lng: 101.6215 } } }] } },
      { json: { status: "ZERO_RESULTS", results: [] } },
      { json: { status: "REQUEST_DENIED", error_message: "The provided API key is invalid." } },
    );
    const c = connectionsFromEnv({ GOOGLE_MAPS_API_KEY: "gm-key" }, { fetch: http.fetch });
    expect(c.status.find((s) => s.service === "geocoder")).toMatchObject({ state: "connected", until: null });

    expect(await c.geocoder.geocode("12 Jalan SS2/24, Petaling Jaya")).toEqual({ kind: "found", lat: 3.1179, lng: 101.6215, formatted: "12, Jalan SS 2/24, 47300 Petaling Jaya" });
    const url = new URL(http.calls[0]!.url);
    expect(url.origin + url.pathname).toBe("https://maps.googleapis.com/maps/api/geocode/json");
    expect(Object.fromEntries(url.searchParams)).toEqual({ address: "12 Jalan SS2/24, Petaling Jaya", components: "country:MY", key: "gm-key" });

    expect(await c.geocoder.geocode("nowhere")).toEqual({ kind: "not-found" });
    const denied = await c.geocoder.geocode("x");
    expect(denied).toEqual({ kind: "failed", reason: "Google Maps refused: REQUEST_DENIED" });
    expect(JSON.stringify(denied)).not.toContain("gm-key");
  });
});
