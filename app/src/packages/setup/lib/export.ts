/**
 * A Supplier chat export as messages: WhatsApp's "Export chat" text (iPhone `[02/01/2026, 08:05:33] Name: text`,
 * Android `02/01/2026, 08:05 - Name: text`, either date order, 12- or 24-hour clock), the same inside the .zip
 * an iPhone shares, or Telegram Desktop's `result.json`. Times are the shop's (Malaysia).
 */
import { readZipText } from "./zip.js";

export interface ChatMessage {
  /** ISO time with +08:00. */
  at: string;
  sender: string;
  text: string;
  /** Line in the .txt where the message starts (1 = first line); null for Telegram. */
  line: number | null;
  /** Telegram message id; null for WhatsApp. */
  messageId: number | null;
}

export interface ChatExport {
  format: "whatsapp" | "telegram";
  /** How the export wrote dates (WhatsApp follows the phone's settings). */
  dateOrder: "dmy" | "mdy" | null;
  messages: ChatMessage[];
}

const IOS = /^‎?\[(\d{1,2})[/.](\d{1,2})[/.](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?\]\s+([^:]+?):\s?(.*)$/i;
const ANDROID = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?\s+[-–]\s+(.*)$/i;
const two = (n: number) => String(n).padStart(2, "0");

/** The export's bytes (a .txt, a .zip with the chat inside, or Telegram's .json) as messages. */
export function readChatExport(fileName: string, bytes: Uint8Array): ChatExport {
  const isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (isZip) {
    const inside = readZipText(bytes, (name) => /\.txt$/i.test(name));
    if (!inside) throw new Error("That .zip has no chat text inside. In WhatsApp: Export chat → Without media.");
    return readText(inside.text);
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");
  if (/\.json$/i.test(fileName) || /^\s*\{/.test(text)) return readTelegram(text);
  return readText(text);
}

function readTelegram(text: string): ChatExport {
  let doc: { messages?: { id?: number; type?: string; date?: string; from?: string; text?: unknown }[] };
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error("That file is not a Telegram chat export (result.json).");
  }
  if (!Array.isArray(doc.messages)) throw new Error("That file is not a Telegram chat export (result.json).");
  const flat = (t: unknown): string => typeof t === "string" ? t : Array.isArray(t) ? t.map((p) => typeof p === "string" ? p : (p as { text?: string })?.text ?? "").join("") : "";
  const messages = doc.messages.flatMap((m) => {
    if (m.type !== "message" || typeof m.date !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(m.date)) return [];
    const body = flat(m.text).trim();
    if (!body) return [];
    return [{ at: `${m.date.slice(0, 19).padEnd(19, ":00")}+08:00`, sender: String(m.from ?? "").trim() || "?", text: body, line: null, messageId: Number(m.id) || null }];
  });
  return { format: "telegram", dateOrder: null, messages };
}

function readText(text: string): ChatExport {
  const lines = text.split(/\r?\n/);
  type Raw = { a: number; b: number; y: string; h: number; mi: string; s: string | undefined; half: string | undefined; sender: string; body: string; line: number; system: boolean };
  const raws: Raw[] = [];
  lines.forEach((raw, i) => {
    const ios = raw.match(IOS);
    if (ios) {
      const [, a, b, y, h, mi, s, half, sender, body] = ios;
      raws.push({ a: Number(a), b: Number(b), y: y!, h: Number(h), mi: mi!, s, half, sender: sender!.trim(), body: body!, line: i + 1, system: /^‎/.test(body!) });
      return;
    }
    const android = raw.match(ANDROID);
    if (android) {
      const [, a, b, y, h, mi, s, half, rest] = android;
      const colon = rest!.match(/^([^:]{1,80}?):\s(.*)$/);
      raws.push({ a: Number(a), b: Number(b), y: y!, h: Number(h), mi: mi!, s, half, sender: colon ? colon[1]!.trim() : "", body: colon ? colon[2]! : rest!, line: i + 1, system: !colon });
      return;
    }
    // A message written over several lines continues here.
    const last = raws.at(-1);
    if (last && raw.trim()) last.body += `\n${raw}`;
  });
  if (!raws.length) throw new Error("No WhatsApp messages found in that file. In WhatsApp: open the chat → Export chat → Without media.");
  const dmy = raws.some((r) => r.a > 12);
  const mdy = raws.some((r) => r.b > 12);
  if (dmy && mdy) throw new Error("The dates in that file mix day/month and month/day; export it again.");
  const dateOrder = mdy ? "mdy" : "dmy";
  const messages = raws.filter((r) => !r.system && r.sender && r.body.trim()).map((r) => {
    const [day, month] = dateOrder === "dmy" ? [r.a, r.b] : [r.b, r.a];
    const year = r.y.length === 2 ? `20${r.y}` : r.y;
    let hour = r.h;
    if (r.half) hour = (hour % 12) + (/^p/i.test(r.half) ? 12 : 0);
    return { at: `${year}-${two(month)}-${two(day)}T${two(hour)}:${r.mi}:${r.s ?? "00"}+08:00`, sender: r.sender, text: r.body.replace(/‎/g, "").trim(), line: r.line, messageId: null };
  });
  return { format: "whatsapp", dateOrder, messages };
}
