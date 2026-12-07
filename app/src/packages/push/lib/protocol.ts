/**
 * The Web Push protocol, written directly on Node's crypto (decision and assessment of the `web-push` npm
 * package: result/research/2026-12-06-web-push.md):
 * - RFC 8291 message encryption, content coding aes128gcm (RFC 8188), one record;
 * - RFC 8292 VAPID: an ES256 JWT for the push service's origin, `Authorization: vapid t=…, k=…`;
 * - RFC 8030 delivery: POST to the subscription's endpoint with TTL and Urgency; 201 sent, 404/410 gone.
 */
import { createCipheriv, createECDH, createHmac, createPrivateKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { PushMessage, PushResult, PushSender, PushSubscriptionKeys, SendOptions, Subscription, VapidKeys } from "./types.js";

const b64 = (value: string) => Buffer.from(value, "base64url");
const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
/** HKDF with one output block (≤ 32 bytes), as RFC 8291 §3.3–3.4 use it. */
const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, length: number) => hmac(hmac(salt, ikm), Buffer.concat([info, Buffer.from([1])])).subarray(0, length);

/** RFC 8188's record size: one record holds the whole (small) message. */
const RECORD_SIZE = 4096;
/** A push service must accept 4096 bytes of payload (RFC 8030 §7.2); the alert stays well under it. */
const MAX_PLAINTEXT = 3_000;

function userKeys(keys: PushSubscriptionKeys) {
  const uaPublic = b64(keys.p256dh);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("The subscription's public key is not a P-256 point");
  const auth = b64(keys.auth);
  if (auth.length !== 16) throw new Error("The subscription's auth secret must be 16 bytes");
  return { uaPublic, auth };
}

/**
 * The encrypted body for one subscription (RFC 8291 §3–4). `fixed` (tests only): the sender's private key
 * and the salt of RFC 8291's example; otherwise both are new for every message.
 */
export function encryptPayload(plaintext: Uint8Array, keys: PushSubscriptionKeys, fixed?: { senderPrivateKey: Buffer; salt: Buffer }): Uint8Array {
  const { uaPublic, auth } = userKeys(keys);
  if (plaintext.length > MAX_PLAINTEXT) throw new Error("The alert is too long to send");
  const sender = createECDH("prime256v1");
  if (fixed) sender.setPrivateKey(fixed.senderPrivateKey);
  else sender.generateKeys();
  const asPublic = sender.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const ecdhSecret = sender.computeSecret(uaPublic);
  // RFC 8291 §3.4: the auth secret and both public keys go into the input keying material.
  const ikm = hkdf(auth, ecdhSecret, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // The last (and only) record ends with the delimiter 0x02 (RFC 8188 §2).
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, body]);
}

/** A new VAPID key pair, base64url: the public key goes to browsers, the private key is a server secret. */
export function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const priv = privateKey.export({ format: "jwk" });
  return {
    publicKey: Buffer.concat([Buffer.from([4]), b64(pub.x!), b64(pub.y!)]).toString("base64url"),
    privateKey: b64(priv.d!).toString("base64url"),
  };
}

/** VAPID JWTs last 12 hours (at most 24, RFC 8292 §2). */
const JWT_SECONDS = 12 * 3600;

/** The `Authorization` header for one endpoint (RFC 8292 §3). */
export function vapidAuthorization(input: VapidKeys & { endpoint: string; subject: string; now: Date }): string {
  const pub = b64(input.publicKey);
  const d = b64(input.privateKey);
  if (pub.length !== 65 || pub[0] !== 4 || d.length !== 32) throw new Error("The VAPID keys are not a P-256 key pair");
  const key = createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: d.toString("base64url"), x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") },
    format: "jwk",
  });
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signingInput = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(input.endpoint).origin, exp: Math.floor(input.now.getTime() / 1000) + JWT_SECONDS, sub: input.subject })}`;
  const signature = sign("sha256", Buffer.from(signingInput), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${signingInput}.${signature.toString("base64url")}, k=${input.publicKey}`;
}

/** The real sender: the push service named by each subscription's endpoint, over `fetch`. */
export function webPushSender(options: { vapid: VapidKeys & { subject: string }; fetch?: typeof globalThis.fetch; now?: () => Date }): PushSender {
  const fetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());
  return {
    configured: true,
    async send(subscription: Subscription, message: PushMessage, send: SendOptions = {}): Promise<PushResult> {
      let url: URL;
      try {
        url = new URL(subscription.endpoint);
      } catch {
        return { kind: "failed", reason: "The subscription's address is not a URL" };
      }
      if (url.protocol !== "https:") return { kind: "failed", reason: "The subscription's address is not https" };
      let body: Uint8Array;
      let authorization: string;
      try {
        body = encryptPayload(Buffer.from(JSON.stringify(message)), subscription);
        authorization = vapidAuthorization({ ...options.vapid, endpoint: subscription.endpoint, now: now() });
      } catch (error) {
        return { kind: "failed", reason: error instanceof Error ? error.message : "Could not prepare the alert" };
      }
      try {
        const response = await fetch(subscription.endpoint, {
          method: "POST",
          headers: {
            authorization,
            "content-encoding": "aes128gcm",
            "content-type": "application/octet-stream",
            ttl: String(Math.max(0, Math.floor(send.ttlSeconds ?? 24 * 3600))),
            urgency: send.urgency ?? "normal",
          },
          body: new Uint8Array(body),
          signal: AbortSignal.timeout(10_000),
          // A push service never redirects: a 3xx is a failure, not a hop to an address nobody checked (review r2 R2-7).
          redirect: "manual",
        });
        if (response.status === 404 || response.status === 410) return { kind: "gone" };
        if (response.status >= 200 && response.status < 300) return { kind: "sent" };
        return { kind: "failed", reason: `The push service answered ${response.status}` };
      } catch (error) {
        // The reason names the kind of error only: never the endpoint (a capability) or a key.
        const name = error instanceof Error ? error.name : "Error";
        return { kind: "failed", reason: name === "TimeoutError" ? "The push service did not answer in 10 seconds" : `Could not reach the push service (${name})` };
      }
    },
  };
}

/** Without VAPID keys: nothing is sent; the morning line stays on the home page and says why. */
export function standInPushSender(): PushSender {
  return {
    configured: false,
    send: async () => ({ kind: "failed", reason: "Phone alerts are not set up on this server (VAPID keys)" }),
  };
}

/**
 * The sender from the environment: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a
 * `mailto:` or `https:` contact for the push services) all set, else the stand-in.
 */
export function pushSenderFromEnv(env: Record<string, string | undefined>, options: { fetch?: typeof globalThis.fetch; now?: () => Date } = {}): PushSender {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject || !/^(mailto:|https:\/\/)/.test(subject)) return standInPushSender();
  return webPushSender({ vapid: { publicKey, privateKey, subject }, ...options });
}
