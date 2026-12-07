/**
 * Loyverse adapter of the POS feed (research 2026-12-06-pos-connectors §2.1). Auth: the shop's own access
 * token (Back Office → Access Tokens) as `Authorization: Bearer`. Receipts: `GET /v1.0/receipts` with
 * `updated_at_min`, `store_id`, `limit` 250 and `cursor` paging; a refund is its own receipt
 * (`receipt_type` REFUND, `refund_for` = the sale); a cancelled receipt has `cancelled_at`. Times are UTC;
 * `receipt_date` (what Loyverse's reports use) becomes `soldAt` in Malaysian time (+08:00, no DST).
 * [unverified, S3 only] field names, the sign of refund quantities (both are read as "goes back"), whether a
 * webhook is signed (it is not trusted: `receiptsByNumber` fetches again), rate limits.
 */
import { amount, call, field, text } from "./http.js";
import type { PosFeed, PosLine, PosReceipt, PosReceipts, PosRefused } from "./ports.js";

const HOST = "https://api.loyverse.com/v1.0";
/** 250 receipts a page; a first pull of 31 days at a busy counter is a few pages. Stops runaway paging. */
const MAX_PAGES = 200;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** 2026-12-07T02:07:14.000Z → 2026-12-07T10:07:14+08:00. */
function malaysian(utc: string): string | null {
  const t = Date.parse(utc);
  if (!Number.isFinite(t)) return null;
  return `${new Date(t + 8 * 3_600_000).toISOString().slice(0, 19)}+08:00`;
}

function lineOf(raw: unknown, refund: boolean): PosLine | null {
  const name = text(raw, "item_name")?.trim() ?? "";
  if (!text(raw, "item_id") || !name) return null;
  const variant = text(raw, "variant_name")?.trim();
  const qty = Math.abs(amount(field(raw, "quantity")) ?? 0);
  if (!qty) return null;
  const total = Math.abs(amount(field(raw, "total_money")) ?? (amount(field(raw, "price")) ?? 0) * qty);
  const sign = refund ? -1 : 1;
  return { product: variant ? `${name} ${variant}` : name, sku: text(raw, "sku") || null, quantity: sign * qty, unitPrice: round2(total / qty), lineTotal: sign * round2(total) };
}

function receiptOf(raw: unknown): PosReceipt | null {
  const receiptId = text(raw, "receipt_number");
  const soldAt = malaysian(text(raw, "receipt_date") ?? text(raw, "created_at") ?? "");
  if (!receiptId || !soldAt) return null;
  const refund = text(raw, "receipt_type") === "REFUND";
  const items = Array.isArray(field(raw, "line_items")) ? (field(raw, "line_items") as unknown[]) : [];
  const lines = items.map((l) => lineOf(l, refund));
  const kept = lines.filter((l): l is PosLine => l !== null);
  const out: PosReceipt = {
    receiptId, kind: refund ? "refund" : "sale", refundOf: refund ? text(raw, "refund_for") : null,
    cancelled: !!text(raw, "cancelled_at"), soldAt, updatedAt: text(raw, "updated_at") ?? text(raw, "created_at") ?? "",
    storeId: text(raw, "store_id"), lines: kept,
  };
  if (kept.length < lines.length) out.customAmounts = lines.length - kept.length;
  return out;
}

export function loyverseFeed(key: string, send: typeof fetch): PosFeed {
  const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  /** Loyverse's own words, with the key cut out if it ever echoes it. */
  const said = (body: unknown) => {
    const errors = field(body, "errors");
    const first = Array.isArray(errors) ? errors[0] : null;
    const words = text(first, "details") ?? text(first, "code") ?? text(body, "message");
    return words ? words.split(key).join("…") : null;
  };
  const refused = (status: number | null): PosRefused | null =>
    status === 401 || status === 403 ? { kind: "refused", reason: "Loyverse refused the key: it was deleted, or Stockvia was removed in Loyverse" } : null;

  async function get(path: string) {
    const answer = await call(send, "Loyverse", `${HOST}${path}`, { method: "GET", headers }, said);
    if (answer.ok) return answer;
    // Loyverse down is not a refusal (review r2 #6).
    if (answer.status !== null && answer.status >= 500) return { kind: "failed" as const, reason: `Loyverse is not answering right now (${answer.status})` };
    return refused(answer.status) ?? answer.failure;
  }

  async function pages(query: URLSearchParams): Promise<PosReceipts> {
    const receipts: PosReceipt[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = new URLSearchParams(query);
      if (cursor) q.set("cursor", cursor);
      const answer = await get(`/receipts?${q}`);
      if (!("ok" in answer)) return answer;
      const list = field(answer.body, "receipts");
      for (const raw of Array.isArray(list) ? list : []) {
        const r = receiptOf(raw);
        if (r) receipts.push(r);
      }
      cursor = text(answer.body, "cursor");
      if (!cursor) return { kind: "receipts", receipts };
    }
    return { kind: "failed", reason: `Loyverse sent more than ${MAX_PAGES} pages of receipts: try again later` };
  }

  return {
    provider: "loyverse",
    async stores() {
      const answer = await get("/stores");
      if (!("ok" in answer)) return answer;
      const list = field(answer.body, "stores");
      const stores = (Array.isArray(list) ? list : [])
        .map((s) => ({ id: text(s, "id") ?? "", name: text(s, "name") ?? "" }))
        .filter((s) => s.id);
      return { kind: "stores", stores };
    },
    receipts({ updatedSince, storeId }) {
      const q = new URLSearchParams();
      if (updatedSince) q.set("updated_at_min", updatedSince);
      if (storeId) q.set("store_id", storeId);
      q.set("limit", "250");
      return pages(q);
    },
    receiptsByNumber(numbers) {
      if (!numbers.length) return Promise.resolve({ kind: "receipts", receipts: [] });
      return pages(new URLSearchParams({ receipt_numbers: numbers.join(","), limit: "250" }));
    },
    async addSaleNotification(url) {
      const answer = await call(send, "Loyverse", `${HOST}/webhooks`, { method: "POST", headers, body: JSON.stringify({ url, type: "receipts.update", status: "ENABLED" }) }, said);
      if (!answer.ok) return { ok: false, reason: (refused(answer.status) ?? answer.failure).reason };
      const id = text(answer.body, "id");
      return id ? { ok: true, id } : { ok: false, reason: "Loyverse did not say which notification it added" };
    },
    async removeSaleNotification(id) {
      const answer = await call(send, "Loyverse", `${HOST}/webhooks/${encodeURIComponent(id)}`, { method: "DELETE", headers }, said);
      // Already gone counts as removed.
      if (!answer.ok && answer.status !== 404) return { ok: false, reason: (refused(answer.status) ?? answer.failure).reason };
      return { ok: true };
    },
  };
}
