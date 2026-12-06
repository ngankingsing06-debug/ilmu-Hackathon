/**
 * Telegram Bot API adapter of Supplier messaging (ADR-0012, research 2026-12-04 §2).
 * A bot cannot start a chat: each Supplier taps `t.me/<bot>?start=<code>` once, and the chat id from that
 * /start is kept with the Supplier (ticket 05). Until then, that Supplier gets the prepared WhatsApp message.
 * Telegram sends `X-Telegram-Bot-Api-Secret-Token` (the `secret_token` given to setWebhook) on every webhook.
 */
import { call, field, sameSecret, text, TIMEOUT_MS } from "./http.js";
import type { Downloaded, InboundFile, InboundMessage, SupplierMessaging, Verified, WebhookRequest } from "./ports.js";
import { prepareOnWhatsapp } from "./stand-ins.js";

export interface TelegramKeys {
  token: string;
  username: string;
  webhookSecret: string;
}

const START = /^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{1,64})\s*$/;

export function telegramMessaging(keys: TelegramKeys, send: typeof fetch): SupplierMessaging {
  const api = (method: string) => `https://api.telegram.org/bot${keys.token}/${method}`;
  const said = (body: unknown) => text(body, "description");
  const post = (method: string, body: unknown) =>
    call(send, "Telegram", api(method), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, said);

  return {
    async send(to, message) {
      if (!to.telegramChatId) return prepareOnWhatsapp(to, message, `${to.name} has not tapped your Telegram link yet: send it from your WhatsApp.`);
      const answer = await post("sendMessage", { chat_id: to.telegramChatId, text: message });
      if (!answer.ok) return answer.failure;
      const id = text(field(answer.body, "result"), "message_id");
      return id ? { kind: "sent", channel: "telegram", messageId: id } : { kind: "failed", reason: "Telegram's answer had no message id" };
    },

    startLink: (code) => `https://t.me/${keys.username}?start=${encodeURIComponent(code)}`,

    async setWebhook(url) {
      const answer = await post("setWebhook", { url, secret_token: keys.webhookSecret, allowed_updates: ["message"] });
      return answer.ok ? { ok: true } : { ok: false, reason: answer.failure.reason };
    },

    verifyWebhook(request: WebhookRequest): Verified<InboundMessage | null> {
      return verifyTelegram(keys.webhookSecret, request);
    },

    /** getFile gives the file's path and size; the bytes come from the file host (bots may download up to 20 MB). */
    async download(fileId, maxBytes): Promise<Downloaded> {
      const answer = await post("getFile", { file_id: fileId });
      if (!answer.ok) return answer.failure;
      const result = field(answer.body, "result");
      const path = text(result, "file_path");
      if (!path) return { kind: "failed", reason: "Telegram gave no path for the file" };
      const size = Number(text(result, "file_size"));
      if (Number.isFinite(size) && size > maxBytes) return tooLarge(size, maxBytes);
      let response: Response;
      try {
        response = await send(`https://api.telegram.org/file/bot${keys.token}/${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch {
        return { kind: "failed", reason: "Telegram's file could not be downloaded" };
      }
      if (!response.ok) return { kind: "failed", reason: `Telegram answered ${response.status} for the file` };
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.length > maxBytes ? tooLarge(bytes.length, maxBytes) : { kind: "file", bytes };
    },
  };
}

const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;
const tooLarge = (size: number, max: number): Downloaded => ({ kind: "failed", reason: `The file is ${mb(size)}, more than the ${mb(max)} Stockvia keeps` });

/** A photo comes in several sizes, smallest first: the last is the original. Telegram sends photos as JPEG. */
function filesOf(message: unknown): InboundFile[] {
  const files: InboundFile[] = [];
  const sizes = field(message, "photo");
  const photo = Array.isArray(sizes) ? sizes[sizes.length - 1] : undefined;
  const fileId = text(photo, "file_id");
  if (fileId) files.push({ kind: "photo", fileId, fileName: null, mimeType: "image/jpeg", size: sizeOf(photo) });
  const document = field(message, "document");
  const documentId = text(document, "file_id");
  if (documentId) {
    files.push({ kind: "document", fileId: documentId, fileName: text(document, "file_name"), mimeType: text(document, "mime_type"), size: sizeOf(document) });
  }
  return files;
}

const sizeOf = (o: unknown) => {
  const n = Number(text(o, "file_size"));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export function verifyTelegram(secret: string, request: WebhookRequest): Verified<InboundMessage | null> {
  const given = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!sameSecret(given, secret)) return { ok: false, reason: "Telegram secret token is missing or wrong" };
  let update: unknown;
  try {
    update = JSON.parse(request.rawBody);
  } catch {
    return { ok: false, reason: "Telegram update is not JSON" };
  }
  const updateId = Number(field(update, "update_id"));
  if (!Number.isInteger(updateId)) return { ok: false, reason: "Telegram update has no update_id" };
  const message = field(update, "message");
  const chatId = text(field(message, "chat"), "id");
  const messageId = text(message, "message_id");
  if (!message || !chatId || !messageId) return { ok: true, event: null };
  const body = text(message, "text") ?? text(message, "caption");
  const from = field(message, "from");
  const date = Number(text(message, "date"));
  return {
    ok: true,
    event: {
      updateId,
      chatId,
      messageId,
      text: body,
      startCode: body ? START.exec(body)?.[1] ?? null : null,
      from: text(from, "username") ?? text(from, "first_name"),
      sentAt: Number.isInteger(date) && date > 0 ? new Date(date * 1000).toISOString() : null,
      files: filesOf(message),
    },
  };
}
