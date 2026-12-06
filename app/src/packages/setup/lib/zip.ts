/**
 * The one text file the Owner needs out of WhatsApp's .zip (iPhone "Export chat" shares `_chat.txt` in a zip),
 * read with Node's own zlib: no dependency. Only stored and deflated entries; anything else is refused.
 */
import { inflateRawSync } from "node:zlib";

const MAX_TEXT = 8_000_000;

export function readZipText(bytes: Uint8Array, wanted: (name: string) => boolean): { name: string; text: string } | null {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: the last 22+ bytes, signature 0x06054b50.
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("That .zip file is damaged.");
  const entries = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const found: { name: string; method: number; compressed: number; size: number; local: number }[] = [];
  for (let n = 0; n < entries && at + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) break;
    const method = buf.readUInt16LE(at + 10);
    const compressed = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    found.push({ name, method, compressed, size, local });
    at += 46 + nameLength + extra + comment;
  }
  const entry = found.find((e) => /(^|\/)_chat\.txt$/i.test(e.name)) ?? found.find((e) => wanted(e.name) && !e.name.startsWith("__MACOSX"));
  if (!entry) return null;
  if (entry.size > MAX_TEXT) throw new Error("The chat inside that .zip is too long. Export a shorter period.");
  const l = entry.local;
  if (buf.readUInt32LE(l) !== 0x04034b50) throw new Error("That .zip file is damaged.");
  const start = l + 30 + buf.readUInt16LE(l + 26) + buf.readUInt16LE(l + 28);
  const data = buf.subarray(start, start + entry.compressed);
  let raw: Buffer;
  if (entry.method === 0) raw = data;
  else if (entry.method === 8) raw = inflateRawSync(data, { maxOutputLength: MAX_TEXT });
  else throw new Error("That .zip uses a compression Stockvia cannot read. Export the chat again.");
  return { name: entry.name, text: raw.toString("utf8").replace(/^﻿/, "") };
}
