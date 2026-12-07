/**
 * Backfill from a Supplier's chat export (spec "Backfill quotes", board 4 screen 21): WhatsApp "Export chat"
 * (.txt or the iPhone .zip, without media) or Telegram's result.json becomes price history with the words and
 * the line each price came from, and the newest price per item becomes the Supplier's baseline (the price on
 * record the agent's ±30% and first-reading holds compare with). The file itself is never stored: it is read
 * in memory and dropped, and the import records when (`file_deleted_at`). Owner only.
 */
import { createHash } from "node:crypto";
import type { Session } from "../db/index.js";
import { readChatExport, type ChatExport } from "./lib/export.js";
import { readPrices } from "./lib/reader.js";

export type { ChatMessage } from "./lib/export.js";

/** A chat export is text: more than this is not a week or a few months of one Supplier's chat. */
export const MAX_CHAT_BYTES = 4_000_000;

export interface ChatPrice {
  at: string;
  line: number | null;
  messageId: number | null;
  words: string;
  /** The shop's item, or null when no item of theirs is named. */
  item: string | null;
  statedPrice: number;
  per: "pack" | "unit" | "kg";
  unitsPerPack: number | null;
  unitPrice: number | null;
  validUntil: string | null;
  status: "kept" | "held" | "superseded";
  holdReason: string | null;
  /** Index in `prices` of the price this one corrects. */
  supersedes: number | null;
  /** The quantity the price is only for ("5 ctn and above"): kept as history, never the baseline. */
  tier: string | null;
}

export interface ChatReading {
  supplier: string;
  format: ChatExport["format"];
  dateOrder: ChatExport["dateOrder"];
  /** Everyone who wrote in the chat, most messages first. */
  senders: { name: string; messages: number }[];
  /** The shop's own name in the chat: given, or the sender who wrote the fewest prices. */
  you: string;
  messages: number;
  prices: number;
  /** Prices matched to one of the shop's items (kept, or corrected later). */
  matched: number;
  held: number;
  readings: ChatPrice[];
}

export interface ChatImportInput {
  supplierId: number;
  fileName: string;
  bytes: Uint8Array;
  /** The shop's own name in the chat (the preview's guess when not given). */
  you?: string;
}

export interface ChatImports {
  /** Reads the export and shows what it would keep and hold. Writes nothing. */
  preview(input: ChatImportInput): Promise<ChatReading>;
  /** Keeps the prices (history, baselines) and drops the file. */
  commit(input: ChatImportInput): Promise<ChatReading & { importId: number; baselines: number; fileDeletedAt: string }>;
  /** Price history for one Supplier, newest first, with the words each price came from. */
  history(supplierId: number): Promise<(ChatPrice & { id: number; importedFrom: string })[]>;
}

const iso = (at: Date | string) => new Date(at).toISOString();

export function chatImportsFor(session: Session, options: { now: () => string }): ChatImports {
  const owner = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner imports Supplier chats");
  };

  async function read(input: ChatImportInput) {
    owner();
    if (!Number.isSafeInteger(input.supplierId)) throw new Error("Unknown Supplier");
    if (!(input.bytes instanceof Uint8Array) || !input.bytes.length) throw new Error("That file is empty.");
    if (input.bytes.length > MAX_CHAT_BYTES) throw new Error("That file is over 4 MB. Export a shorter period, without media.");
    const [supplier] = await session.query<{ name: string }>(`select name from suppliers where id = $1`, [input.supplierId]);
    if (!supplier) throw new Error("Unknown Supplier");
    const items = (await session.query<{ id: number; ingredientId: number; ingredient: string; unit: "kg" | "l" | "pcs"; names: string[]; unitsPerPack: number }>(
      `select s.id, s.ingredient_id as "ingredientId", i.name as ingredient, i.unit, s.names, s.units_per_pack as "unitsPerPack"
       from supplier_items s join ingredients i on i.id = s.ingredient_id where s.supplier_id = $1 order by s.id`, [input.supplierId],
    )).map((r) => ({ supplierItemId: Number(r.id), ingredientId: Number(r.ingredientId), ingredient: r.ingredient, unit: r.unit, names: r.names, unitsPerPack: Number(r.unitsPerPack) }));
    const chat = readChatExport(input.fileName, input.bytes);
    const counts = new Map<string, number>();
    for (const m of chat.messages) counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1);
    const senders = [...counts].map(([name, messages]) => ({ name, messages })).sort((a, b) => b.messages - a.messages || a.name.localeCompare(b.name));
    let you = typeof input.you === "string" ? input.you.trim() : "";
    if (you && !counts.has(you)) throw new Error(`Nobody called "${you}" wrote in that chat`);
    if (!you) {
      // The shop asks; the Supplier quotes: the sender with the fewest prices is the shop.
      const priced = (name: string) => chat.messages.filter((m) => m.sender === name && /rm\s?\d/i.test(m.text)).length;
      you = [...senders].sort((a, b) => priced(a.name) - priced(b.name) || b.messages - a.messages)[0]?.name ?? "";
    }
    const readings = readPrices(chat.messages, you, items);
    const named = new Map(items.map((i) => [i.supplierItemId, i.ingredient]));
    const prices: ChatPrice[] = readings.map((r) => ({
      at: r.at, line: r.line, messageId: r.messageId, words: r.words, item: r.item ? named.get(r.item.supplierItemId)! : null,
      statedPrice: r.statedPrice, per: r.per, unitsPerPack: r.unitsPerPack, unitPrice: r.unitPrice, validUntil: r.validUntil,
      status: r.status, holdReason: r.holdReason, supersedes: r.supersedes, tier: r.tier,
    }));
    const reading: ChatReading = {
      supplier: supplier.name, format: chat.format, dateOrder: chat.dateOrder, senders, you, messages: chat.messages.length,
      prices: prices.length, matched: prices.filter((p) => p.status !== "held").length, held: prices.filter((p) => p.status === "held").length,
      readings: prices,
    };
    return { reading, raw: readings };
  }

  return {
    preview: async (input) => (await read(input)).reading,

    async commit(input) {
      const { reading, raw } = await read(input);
      const at = options.now();
      const sha = createHash("sha256").update(input.bytes).digest("hex");
      const fileName = (typeof input.fileName === "string" ? input.fileName : "").replace(/[\\/]/g, " ").trim().slice(0, 200) || "chat export";
      return session.transaction(async (tx) => {
        const [row] = await tx.query<{ id: number }>(
          `insert into chat_imports (supplier_id, file_name, file_sha256, imported_at, messages, prices, matched, held, file_deleted_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $4) returning id`,
          [input.supplierId, fileName, sha, at, reading.messages, reading.prices, reading.matched, reading.held],
        );
        const importId = Number(row!.id);
        // The baseline: per item, the newest kept price for any quantity (never a tier: "RM 204 if 5 ctn and
        // above" says nothing of what a smaller order costs; a pack price before a per-kg one at the same time),
        // when it is newer than the price on record. It is written first, so its history row can point to it.
        const newest = new Map<number, number>();
        raw.forEach((r, i) => {
          if (r.status !== "kept" || !r.item || r.tier) return;
          const was = newest.get(r.item.ingredientId);
          const w = was === undefined ? null : raw[was]!;
          if (!w || r.at > w.at || (r.at === w.at && w.per !== "pack" && r.per === "pack")) newest.set(r.item.ingredientId, i);
        });
        const priceOf = new Map<number, number>();
        for (const [ingredientId, i] of newest) {
          const r = raw[i]!;
          const day = r.at.slice(0, 10);
          const [onRecord] = await tx.query<{ day: string | null }>(
            `select max(quoted_on)::text as day from supplier_prices where supplier_id = $1 and ingredient_id = $2`, [input.supplierId, ingredientId],
          );
          if (onRecord?.day && onRecord.day >= day) continue;
          const [price] = await tx.query<{ id: number }>(
            `insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, $4) returning id`,
            [input.supplierId, ingredientId, Math.round(r.unitPrice! * 100) / 100, day],
          );
          priceOf.set(i, Number(price!.id));
        }
        const ids: number[] = [];
        for (const [i, r] of raw.entries()) {
          const [saved] = await tx.query<{ id: number }>(
            `insert into price_history (chat_import_id, supplier_id, supplier_item_id, ingredient_id, quoted_at, stated_price, per, units_per_pack,
               unit_price, valid_until, source_line, source_message, source_words, status, hold_reason, supersedes, price_id, tier)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) returning id`,
            [importId, input.supplierId, r.item?.supplierItemId ?? null, r.item?.ingredientId ?? null, r.at, r.statedPrice, r.per, r.unitsPerPack,
              r.unitPrice, r.validUntil, r.line, r.messageId, r.words, r.status, r.holdReason, r.supersedes === null ? null : ids[r.supersedes]!, priceOf.get(i) ?? null, r.tier],
          );
          ids.push(Number(saved!.id));
        }
        const baselines = priceOf.size;
        return { ...reading, importId, baselines, fileDeletedAt: iso(at) };
      });
    },

    async history(supplierId) {
      owner();
      const rows = await session.query<{
        id: number; at: Date; line: number | null; messageId: number | null; words: string; item: string | null; statedPrice: number; per: ChatPrice["per"];
        unitsPerPack: number | null; unitPrice: number | null; validUntil: string | null; status: ChatPrice["status"]; holdReason: string | null; supersedes: number | null; tier: string | null; file: string;
      }>(
        `select h.id, h.quoted_at as at, h.source_line as line, h.source_message as "messageId", h.source_words as words, i.name as item,
                h.stated_price as "statedPrice", h.per, h.units_per_pack as "unitsPerPack", h.unit_price as "unitPrice", h.valid_until::text as "validUntil",
                h.status, h.hold_reason as "holdReason", h.supersedes, h.tier, c.file_name as file
         from price_history h join chat_imports c on c.id = h.chat_import_id left join ingredients i on i.id = h.ingredient_id
         where h.supplier_id = $1 order by h.quoted_at desc, h.id desc`, [supplierId],
      );
      return rows.map((r) => ({ ...r, id: Number(r.id), at: iso(r.at), supersedes: r.supersedes === null ? null : Number(r.supersedes), importedFrom: r.file }));
    },
  };
}
