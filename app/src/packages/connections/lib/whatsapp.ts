/**
 * WhatsApp Business Platform (Cloud API) adapter of Supplier messaging (ticket real-shop/19; research
 * 2026-12-01-whatsapp-cloud-api.md and 2026-12-04-supplier-messaging-and-payouts.md §1). A new number on the shop's
 * Meta app; Stockvia sends to each Supplier's WhatsApp number itself.
 *
 * - Inside the 24-hour customer service window (the Supplier wrote in the last 24 hours) a message goes as text.
 *   Outside it only an approved template may go: `WHATSAPP_TEMPLATE`, a Utility template whose body has one
 *   variable ("{{1}}") between fixed words, filled with the message on one line (Meta forbids new lines in a
 *   variable). The Supplier's reply opens the window for the rest.
 * - Its webhook carries `X-Hub-Signature-256: sha256=<HMAC-SHA256 of the raw body with the app secret>`; anything
 *   else is refused. Meta's GET handshake echoes `hub.challenge` for the shop's verify token (`whatsappChallenge`).
 * - It wraps the other messaging adapter (Telegram, or the stand-in): a Supplier who tapped the Telegram link stays
 *   on Telegram, and Telegram's webhook and links work as before.
 */
import { createHash, createHmac } from "node:crypto";
import { call, field, sameSecret, text, TIMEOUT_MS } from "./http.js";
import type { Downloaded, InboundFile, InboundMessage, SupplierMessaging, VerifiedMessages, WebhookRequest } from "./ports.js";

export interface WhatsAppKeys {
  token: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  /** The approved template's name; its language is `templateLanguage` (default "en"). */
  template: string;
  templateLanguage?: string;
}

const GRAPH = "https://graph.facebook.com/v21.0";
const WINDOW_MS = 24 * 3_600_000;
/** Meta's limit for a template body variable is 1,024 characters; kept a little under. */
const MAX_PARAMETER = 1000;
const REFUSED = { ok: false as const, reason: "WhatsApp signature is missing or wrong" };

/** One line for a template variable: no new lines, tabs or runs of 4+ spaces (Meta refuses them). Never cut: a longer one is not sent as a template. */
const oneLine = (s: string) => s.split(/\n+/).map((l) => l.trim()).filter(Boolean).join(" · ").replace(/\s{2,}/g, " ");

/** A Malaysian number as WhatsApp writes it: digits only, a local leading 0 as 60 (the same rule as the Owner's phone). */
export const whatsappNumber = (phone: string) => phone.replace(/\D/g, "").replace(/^0/, "60");

/** A WhatsApp message id as a stable negative number, so it never meets a Telegram update id (positive). */
export function whatsappUpdateId(messageId: string): number {
  const h = createHash("sha256").update(messageId, "utf8").digest();
  return -(h.readUIntBE(0, 6) + 1);
}

export function whatsappMessaging(keys: WhatsAppKeys, send: typeof fetch, other: SupplierMessaging, now: () => Date = () => new Date()): SupplierMessaging {
  const said = (body: unknown) => text(field(body, "error"), "message");
  const post = (body: unknown) =>
    call(send, "WhatsApp", `${GRAPH}/${keys.phoneNumberId}/messages`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${keys.token}` }, body: JSON.stringify(body),
    }, said);

  return {
    async send(to, message) {
      // A Supplier on Telegram stays there; without a number, WhatsApp cannot reach them.
      if (to.telegramChatId || !to.whatsapp) return other.send(to, message);
      const lastIn = to.whatsappLastIn ? Date.parse(to.whatsappLastIn) : NaN;
      const open = Number.isFinite(lastIn) && now().getTime() - lastIn < WINDOW_MS;
      const number = whatsappNumber(to.whatsapp);
      const line = oneLine(message);
      // Outside the window only the template may go, and its one variable has a limit: a longer message is never
      // cut, it is prepared for the Owner to send from their own WhatsApp (review r1, N-6).
      if (!open && line.length > MAX_PARAMETER) return other.send(to, message);
      const body = open
        ? { messaging_product: "whatsapp", to: number, type: "text", text: { body: message } }
        : {
            messaging_product: "whatsapp", to: number, type: "template",
            template: { name: keys.template, language: { code: keys.templateLanguage ?? "en" }, components: [{ type: "body", parameters: [{ type: "text", text: line }] }] },
          };
      const answer = await post(body);
      if (!answer.ok) return answer.failure;
      const messages = field(answer.body, "messages");
      const id = Array.isArray(messages) ? text(messages[0], "id") : null;
      return id ? { kind: "sent", channel: "whatsapp", messageId: id } : { kind: "failed", reason: "WhatsApp's answer had no message id" };
    },

    startLink: (code) => other.startLink(code),
    // Meta's webhook is set once in the App Dashboard; this points Telegram's, when there is a bot.
    setWebhook: (url) => other.setWebhook(url),

    verifyWebhook(request: WebhookRequest): VerifiedMessages {
      if (!request.headers.has("x-hub-signature-256")) return other.verifyWebhook(request);
      return verifyWhatsApp(keys.appSecret, request);
    },

    async download(fileId, maxBytes): Promise<Downloaded> {
      if (!fileId.startsWith("wa:")) return other.download ? other.download(fileId, maxBytes) : { kind: "failed", reason: "This file cannot be downloaded" };
      // A media id gives a URL for 5 minutes; the bytes need the same token.
      const meta = await call(send, "WhatsApp", `${GRAPH}/${encodeURIComponent(fileId.slice(3))}`, { headers: { Authorization: `Bearer ${keys.token}` } }, said);
      if (!meta.ok) return meta.failure;
      const url = text(meta.body, "url");
      const size = Number(text(meta.body, "file_size"));
      if (!url) return { kind: "failed", reason: "WhatsApp gave no address for the file" };
      if (Number.isFinite(size) && size > maxBytes) return { kind: "failed", reason: "The file is larger than Stockvia keeps" };
      let response: Response;
      try {
        response = await send(url, { headers: { Authorization: `Bearer ${keys.token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch {
        return { kind: "failed", reason: "WhatsApp's file could not be downloaded" };
      }
      if (!response.ok) return { kind: "failed", reason: `WhatsApp answered ${response.status} for the file` };
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.length > maxBytes ? { kind: "failed", reason: "The file is larger than Stockvia keeps" } : { kind: "file", bytes };
    },
  };
}

/**
 * Every message in a signed WhatsApp webhook, in order (Meta may batch several, review r1 I-5): the first as `event`,
 * the rest in `more`. Null for a delivery status or anything that is not a message.
 */
export function verifyWhatsApp(appSecret: string, request: WebhookRequest): VerifiedMessages {
  const given = request.headers.get("x-hub-signature-256") ?? "";
  const expected = `sha256=${createHmac("sha256", appSecret).update(request.rawBody, "utf8").digest("hex")}`;
  if (!given.startsWith("sha256=") || !sameSecret(given, expected)) return REFUSED;
  let body: unknown;
  try {
    body = JSON.parse(request.rawBody);
  } catch {
    return { ok: false, reason: "WhatsApp webhook is not JSON" };
  }
  const found: InboundMessage[] = [];
  const entries = field(body, "entry");
  for (const entry of Array.isArray(entries) ? entries : []) {
    const changes = field(entry, "changes");
    for (const change of Array.isArray(changes) ? changes : []) {
      const value = field(change, "value");
      const messages = field(value, "messages");
      const contacts = field(value, "contacts");
      for (const m of Array.isArray(messages) ? messages : []) {
        const from = text(m, "from");
        const contact = Array.isArray(contacts) ? contacts.find((c) => text(c, "wa_id") === from) ?? contacts[0] : undefined;
        const one = messageOf(m, text(field(contact, "profile"), "name"));
        if (one) found.push(one);
      }
    }
  }
  const [first, ...more] = found;
  return first ? { ok: true, event: first, ...(more.length ? { more } : {}) } : { ok: true, event: null };
}

/** One message of the webhook as the port's inbound message; null without a sender or id. */
function messageOf(m: unknown, name: string | null): InboundMessage | null {
  const from = text(m, "from");
  const id = text(m, "id");
  if (!m || !from || !id) return null;
  const type = text(m, "type");
  const files: InboundFile[] = [];
  for (const kind of ["image", "document"] as const) {
    const media = field(m, kind);
    const mediaId = text(media, "id");
    if (type === kind && mediaId) files.push({ kind: kind === "image" ? "photo" : "document", fileId: `wa:${mediaId}`, fileName: text(media, "filename"), mimeType: text(media, "mime_type"), size: null });
  }
  const caption = type === "image" || type === "document" ? text(field(m, type), "caption") : null;
  const seconds = Number(text(m, "timestamp"));
  return {
    updateId: whatsappUpdateId(id),
    chatId: `wa:${whatsappNumber(from)}`,
    messageId: id,
    text: text(field(m, "text"), "body") ?? caption,
    startCode: null,
    from: name,
    sentAt: Number.isInteger(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null,
    files,
  };
}

/** Meta's GET verification: the challenge to echo when `hub.verify_token` is the shop's; null otherwise. */
export function challengeFor(verifyToken: string, params: URLSearchParams): string | null {
  if (!verifyToken) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  if (!sameSecret(params.get("hub.verify_token") ?? "", verifyToken)) return null;
  const challenge = params.get("hub.challenge") ?? "";
  return /^[A-Za-z0-9_-]{1,200}$/.test(challenge) ? challenge : null;
}
