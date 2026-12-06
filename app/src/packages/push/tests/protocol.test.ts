// The Web Push protocol written directly (ticket real-shop/13; result/research/2026-12-06-web-push.md):
// the payload encryption is checked against RFC 8291's own worked example (an independent source), the
// VAPID header (RFC 8292) by verifying its signature with the public key, and the sender's reading of the
// push service's answers through a recording fetch. No test reaches a real push service.
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encryptPayload, generateVapidKeys, vapidAuthorization, webPushSender } from "../protocol.js";

const b64 = (s: string) => Buffer.from(s.replace(/\s+/g, ""), "base64url");

// RFC 8291 §5 and Appendix A.
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body: `DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml
         mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT
         pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN`,
};

/** A browser's subscription keys, as PushSubscription.toJSON() gives them. */
function browserKeys() {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const raw = Buffer.concat([Buffer.from([4]), b64(jwk.x!), b64(jwk.y!)]);
  return { p256dh: raw.toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") };
}

/** A push service stub: answers each POST with `status` and keeps what was sent. */
function pushService(...statuses: number[]) {
  const calls: { url: string; headers: Record<string, string>; body: Buffer }[] = [];
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => (headers[k] = v));
    calls.push({ url: String(input), headers, body: Buffer.from(init.body as Uint8Array) });
    const status = statuses[Math.min(calls.length - 1, statuses.length - 1)] ?? 201;
    return new Response(status === 201 ? "" : "nope", { status });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("payload encryption (RFC 8291, aes128gcm)", () => {
  it("gives the RFC's own example body for its keys and salt", () => {
    const body = encryptPayload(Buffer.from(RFC.plaintext), { p256dh: RFC.uaPublic, auth: RFC.auth }, { senderPrivateKey: b64(RFC.asPrivate), salt: b64(RFC.salt) });
    expect(Buffer.from(body).toString("base64url")).toBe(RFC.body.replace(/\s+/g, ""));
  });

  it("uses a new sender key and salt for every message", () => {
    const keys = browserKeys();
    const a = Buffer.from(encryptPayload(Buffer.from("same"), keys));
    const b = Buffer.from(encryptPayload(Buffer.from("same"), keys));
    expect(a.subarray(0, 16).equals(b.subarray(0, 16))).toBe(false);
    expect(a.equals(b)).toBe(false);
  });

  it("refuses keys that are not a P-256 point and a 16-byte secret", () => {
    expect(() => encryptPayload(Buffer.from("x"), { p256dh: "AAAA", auth: RFC.auth })).toThrow(/key/i);
    expect(() => encryptPayload(Buffer.from("x"), { p256dh: RFC.uaPublic, auth: "AAAA" })).toThrow(/auth/i);
  });
});

describe("VAPID (RFC 8292)", () => {
  it("signs a JWT for the push service's origin that the public key verifies", () => {
    const keys = generateVapidKeys();
    const header = vapidAuthorization({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", ...keys, subject: "mailto:team@example.com", now: new Date("2026-12-06T23:30:00Z") });
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [jwt, k] = [match![1]!, match![2]!];
    expect(k).toBe(keys.publicKey);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(b64(h!).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    const claims = JSON.parse(b64(p!).toString());
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.sub).toBe("mailto:team@example.com");
    // At most 24 hours ahead (RFC 8292 §2).
    expect(claims.exp - Date.parse("2026-12-06T23:30:00Z") / 1000).toBeLessThanOrEqual(24 * 3600);
    expect(claims.exp).toBeGreaterThan(Date.parse("2026-12-06T23:30:00Z") / 1000);
    const pub = b64(k);
    const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") }, format: "jwk" });
    expect(verify("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }, b64(s!))).toBe(true);
  });

  it("makes key pairs of the right sizes (65-byte public, 32-byte private)", () => {
    const keys = generateVapidKeys();
    expect(b64(keys.publicKey)).toHaveLength(65);
    expect(b64(keys.privateKey)).toHaveLength(32);
  });
});

describe("the sender", () => {
  const vapid = { ...generateVapidKeys(), subject: "mailto:team@example.com" };
  const subscription = { endpoint: "https://updates.push.services.mozilla.com/wpush/v2/xyz", ...browserKeys() };
  const message = { title: "Stockvia", body: "3 items run out by Thu.", url: "/owner/buy" };

  it("posts the encrypted message with the VAPID header, TTL and urgency, and reads 201 as sent", async () => {
    const service = pushService(201);
    const result = await webPushSender({ vapid, fetch: service.fetch }).send(subscription, message, { ttlSeconds: 4 * 3600, urgency: "high" });
    expect(result).toEqual({ kind: "sent" });
    const call = service.calls[0]!;
    expect(call.url).toBe(subscription.endpoint);
    expect(call.headers["content-encoding"]).toBe("aes128gcm");
    expect(call.headers["content-type"]).toBe("application/octet-stream");
    expect(call.headers.ttl).toBe("14400");
    expect(call.headers.urgency).toBe("high");
    expect(call.headers.authorization).toMatch(/^vapid t=.+, k=/);
    // Nothing of the message travels in clear.
    expect(call.body.includes(Buffer.from("run out"))).toBe(false);
    // Header: 16-byte salt, record size 4096, the 65-byte sender key.
    expect(call.body.readUInt32BE(16)).toBe(4096);
    expect(call.body[20]).toBe(65);
  });

  it("reads 404 and 410 as gone, anything else as failed with the status", async () => {
    for (const status of [404, 410]) expect(await webPushSender({ vapid, fetch: pushService(status).fetch }).send(subscription, message)).toEqual({ kind: "gone" });
    const failed = await webPushSender({ vapid, fetch: pushService(429).fetch }).send(subscription, message);
    expect(failed).toEqual({ kind: "failed", reason: expect.stringContaining("429") });
  });

  it("reads a network error as failed, without the endpoint or keys in the reason", async () => {
    const fetch = (async () => { throw new Error("getaddrinfo ENOTFOUND updates.push.services.mozilla.com"); }) as unknown as typeof globalThis.fetch;
    const result = await webPushSender({ vapid, fetch }).send(subscription, message);
    expect(result.kind).toBe("failed");
    expect(JSON.stringify(result)).not.toContain("xyz");
    expect(JSON.stringify(result)).not.toContain(vapid.privateKey);
  });

  it("refuses an endpoint that is not https", async () => {
    const service = pushService(201);
    const result = await webPushSender({ vapid, fetch: service.fetch }).send({ ...subscription, endpoint: "http://evil.example/x" }, message);
    expect(result.kind).toBe("failed");
    expect(service.calls).toHaveLength(0);
  });
});
