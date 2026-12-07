/**
 * pos-sync: the shop's connected POS (design pic/stockvia-shop-8-pos-connect.png, screens 37–43; Loyverse
 * first, by the Owner's own access key). Connect checks the key and keeps it sealed; the first pull is
 * previewed before anything is saved, then imported through the same sales import as a file (so refunds,
 * new products, duplicates and Undo behave the same); after that each check asks the POS for what changed
 * since the last one, with an overlap, so nothing is missed and nothing is counted twice. A receipt cancelled
 * in the POS after it came in is taken out again. A sale notification is only a hint: its receipts are
 * fetched again with the key, never read from the notification's body.
 *
 * Trouble: a POS that does not answer is "retrying" (the Owner's bell after 3 hours); refused twice is
 * "refused" (Access removed, on the bell at once). Stock meanwhile is estimated from usual sales (elsewhere).
 */
import type { PosFeed, PosReceipt } from "../connections/index.js";
import type { Session } from "../db/index.js";
import { salesFor, type ImportResult } from "../sales/index.js";
import { openKey, sealKey } from "./lib/seal.js";

export { MIN_POS_SECRET } from "./lib/seal.js";

/** The next check asks from this long before the latest change seen: a receipt saved late is not missed. */
const OVERLAP_MS = 10 * 60_000;
/** A POS failing this long reaches the Owner's bell (design 43). */
export const TELL_OWNER_AFTER_MS = 3 * 3_600_000;
/** Refused this many times in a row: the key or sign-in was removed. */
const REFUSED_AFTER = 2;
const UNDO_MS = 24 * 3_600_000;

export interface PosStatus {
  provider: "loyverse";
  store: string | null;
  storeId: string | null;
  /** The key's last 4 characters ("Access key · ends a91f"). */
  keyEnds: string;
  connectedAt: string;
  /** The first pull is in (it may have brought nothing). */
  imported: boolean;
  /** The first import, while it can still be undone. */
  firstImport: { id: number; receipts: number; lines: number; undoUntil: string } | null;
  lastSaleAt: string | null;
  lastCheckAt: string | null;
  state: "connected" | "retrying" | "refused";
  failingSince: string | null;
  problem: string | null;
  /** The trouble is on the Owner's bell. */
  ownerTold: boolean;
  /** Stockvia's sale notification is in the POS (otherwise only the regular check brings sales). */
  notification: boolean;
  /** What came in after the first import. */
  sinceFirst: { receipts: number; refunds: number };
  /** The newest sale the POS brought in (design 39's one-sale check): what was rung up, when, and when it came in. */
  lastReceipt: { receiptId: string; soldAt: string; arrivedAt: string; lines: { product: string; quantity: number }[] } | null;
}

/** Screen 38: what the first pull would bring in, before anything is saved. */
export interface PosPreview {
  receipts: number;
  lines: number;
  refunds: number;
  /** Receipts cancelled in the POS: left out. */
  cancelled: number;
  /** Lines with no product (a custom amount): skipped. */
  customAmounts: number;
  duplicates: number;
  newProducts: number;
  /** Rows the import could not count (a bad date or quantity). */
  skipped: number;
  covers: { from: string; to: string } | null;
  /** The earliest sale the POS gave (Loyverse's free plan may keep only 31 days). */
  firstSale: string | null;
}

export type PosSyncResult =
  | { ok: true; receipts: number; lines: number; refunds: number; cancelled: number; newProducts: number }
  | { ok: false; state: "retrying" | "refused" | "not-connected"; reason: string };

export interface PosSync {
  status(): Promise<PosStatus | null>;
  /** Checks the key with the POS and keeps it, sealed. An account with several stores asks which one first. */
  connect(input: { key: string; storeId?: string }): Promise<{ kind: "stores"; stores: { id: string; name: string }[] } | { kind: "connected"; store: string }>;
  preview(): Promise<PosPreview>;
  /** The first pull, imported; then the sale notification is added. */
  importFirst(): Promise<ImportResult & { cancelled: number; customAmounts: number }>;
  /** One check: what changed in the POS since the last one. */
  sync(): Promise<PosSyncResult>;
  /** A sale notification's raw body: its receipt numbers are fetched again. */
  notified(rawBody: string): Promise<PosSyncResult>;
  /**
   * A new key for the same account (design 43: "Key stopped working" → Paste a new key). Checked first; a key
   * for another account (the store is not in it) or a refused key changes nothing. Then one check catches up.
   */
  replaceKey(key: string): Promise<PosSyncResult>;
  /** Takes back the first import and every POS import since, and disconnects (design 39). */
  undo(): Promise<{ receipts: number; lines: number }>;
  /** Removes the sale notification and the key. The sales stay. */
  disconnect(): Promise<void>;
}

export interface PosSyncDeps {
  feedFor(key: string): PosFeed;
  /** POS_KEY_SECRET. */
  secret: string;
  /** Now, ISO with the shop's offset. */
  now(): string;
  /** Where the POS posts sale notifications (https), or null: then only the regular check brings sales. */
  notifyUrl: string | null;
}

interface Row {
  id: number;
  provider: "loyverse";
  store_id: string | null;
  store_name: string | null;
  sealed_key: string;
  key_ends: string;
  notification_id: string | null;
  connected_at: Date;
  first_imported_at: Date | null;
  first_import_id: number | null;
  synced_until: Date | null;
  last_sale_at: Date | null;
  last_check_at: Date | null;
  state: PosStatus["state"];
  failing_since: Date | null;
  refusals: number;
  last_problem: string | null;
  owner_told_at: Date | null;
}

/** A time from the database in Malaysian time, as the screens show it: 2026-12-07T10:07:14+08:00. */
const local = (at: Date | string | null) => (at === null ? null : `${new Date(new Date(at).getTime() + 8 * 3_600_000).toISOString().slice(0, 19)}+08:00`);
const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The POS's receipts as a sales file in the import's own columns (one row per line). */
function asCsv(receipts: PosReceipt[]): string {
  const rows = [["receipt_id", "sold_at", "product", "quantity", "unit_price", "refund_of"]];
  for (const r of receipts) for (const l of r.lines) rows.push([r.receiptId, r.soldAt, l.product, String(l.quantity), String(l.unitPrice), r.refundOf ?? ""]);
  return rows.map((row) => row.map(cell).join(",")).join("\n") + "\n";
}

export function posSyncFor(session: Session, deps: PosSyncDeps): PosSync {
  if (session.actor.role !== "owner") throw new Error("Only the Owner connects the POS");
  const sales = () => salesFor(session, { retail: true });

  async function live(): Promise<Row | null> {
    const [row] = await session.query<Row>(`select * from pos_connections where disconnected_at is null`);
    return row ?? null;
  }
  async function needLive(): Promise<Row> {
    const row = await live();
    if (!row) throw new Error("No POS is connected");
    return row;
  }
  const feedOf = (row: Row) => deps.feedFor(openKey(deps.secret, row.sealed_key));

  /** Best effort: a key already removed in Loyverse (or unreadable here) cannot remove its notification, and need not. */
  async function removeNotification(row: Row) {
    try {
      await feedOf(row).removeSaleNotification(row.notification_id!);
    } catch {
      // nothing to do
    }
  }

  async function everything(row: Row): Promise<PosReceipt[]> {
    const got = await feedOf(row).receipts({ updatedSince: null, storeId: row.store_id });
    if (got.kind === "refused") throw new Error("Loyverse did not accept this key: copy it again, or make a new one in Access Tokens");
    if (got.kind === "failed") throw new Error(`${got.reason}: try again in a minute`);
    return got.receipts.filter((r) => !row.store_id || !r.storeId || r.storeId === row.store_id);
  }

  /** Imports receipts (cancelled ones taken out), and anything changed in the POS since it came in. */
  async function apply(receipts: PosReceipt[], options: { dryRun?: boolean } = {}) {
    const cancelled = receipts.filter((r) => r.cancelled);
    const kept = receipts.filter((r) => !r.cancelled && r.lines.length);
    const at = deps.now();
    const removed = options.dryRun ? { receipts: 0, lines: 0 } : await sales().removeReceipts(cancelled.map((r) => ({ posId: r.receiptId, day: r.soldAt.slice(0, 10) })));
    let result = await sales().importPosCsv(asCsv(kept), undefined, { at, source: "pos", dryRun: options.dryRun });
    // Changed in the POS since it came in (a line edited): the POS's version replaces ours.
    if (!options.dryRun && result.changedReceipts.length) {
      const changed = kept.filter((r) => result.changedReceipts.includes(r.receiptId));
      await sales().removeReceipts(changed.map((r) => ({ posId: r.receiptId, day: r.soldAt.slice(0, 10) })));
      const again = await sales().importPosCsv(asCsv(changed), undefined, { at, source: "pos" });
      result = { ...result, receipts: result.receipts + again.receipts, lines: result.lines + again.lines, changedReceipts: [] };
    }
    const customAmounts = receipts.reduce((n, r) => n + (r.cancelled ? 0 : (r.customAmounts ?? 0)), 0);
    return { result, cancelled: cancelled.length, removed: removed.receipts, customAmounts, kept };
  }

  /**
   * After a good check: the latest sale seen, and any trouble cleared. Only a full check (`advance`) moves
   * where the next one starts: a sale notification names a few receipts, and moving past what it did not
   * name would lose a sale or a cancel that was never notified (review r2 #1).
   */
  async function checked(row: Row, receipts: PosReceipt[], advance = true, askedAt: string | null = null) {
    // An empty pull still moves the start to when it was asked: not the whole history at every check (code review r1 N-8).
    const changed = !advance ? null : receipts.map((r) => r.updatedAt).filter((t) => Number.isFinite(Date.parse(t))).sort().at(-1) ?? askedAt;
    const sold = receipts.filter((r) => !r.cancelled && r.kind === "sale").map((r) => new Date(r.soldAt).toISOString()).sort().at(-1) ?? null;
    await session.query(
      `update pos_connections set synced_until = greatest(synced_until, $2::timestamptz), last_sale_at = greatest(last_sale_at, $3::timestamptz),
              last_check_at = $4, state = 'connected', failing_since = null, refusals = 0, last_problem = null, owner_told_at = null
       where id = $1`,
      [row.id, changed, sold, deps.now()],
    );
  }

  /**
   * After a failed check: Trying again, or Key stopped working; the bell when it lasts. A key this server can
   * no longer open (POS_KEY_SECRET changed) is stopped at once: only a new key helps (review r2 #3).
   */
  async function failed(row: Row, kind: "refused" | "failed" | "unreadable", reason: string): Promise<PosSyncResult> {
    const now = deps.now();
    const refusals = kind === "unreadable" ? Math.max(REFUSED_AFTER, row.refusals + 1) : kind === "refused" ? row.refusals + 1 : 0;
    const state = refusals >= REFUSED_AFTER ? "refused" : "retrying";
    const since = row.failing_since ? row.failing_since.toISOString() : now;
    const tell = state === "refused" || Date.parse(now) - Date.parse(since) >= TELL_OWNER_AFTER_MS;
    await session.query(
      `update pos_connections set state = $2, refusals = $3, failing_since = coalesce(failing_since, $4::timestamptz), last_problem = $5,
              last_check_at = $4, owner_told_at = case when $6 then coalesce(owner_told_at, $4::timestamptz) else owner_told_at end
       where id = $1`,
      [row.id, state, refusals, now, reason.slice(0, 500), tell],
    );
    return { ok: false, state, reason };
  }

  async function check(row: Row, fetch: (feed: PosFeed) => ReturnType<PosFeed["receipts"]>, advance = true): Promise<PosSyncResult> {
    // Claimed but still running (no import id, never checked): wait, or Undo would miss what this check brings in.
    if (!row.first_imported_at || (row.first_import_id === null && row.last_check_at === null)) return { ok: false, state: "not-connected", reason: "The first import is not done yet" };
    let feed: PosFeed;
    try {
      feed = feedOf(row);
    } catch (error) {
      return failed(row, "unreadable", error instanceof Error ? error.message : "The POS key cannot be read: paste it again");
    }
    const got = await fetch(feed);
    if (got.kind !== "receipts") return failed(row, got.kind, got.reason);
    const mine = got.receipts.filter((r) => !row.store_id || !r.storeId || r.storeId === row.store_id);
    const done = await apply(mine);
    await checked(row, mine, advance);
    return { ok: true, receipts: done.result.receipts, lines: done.result.lines, refunds: done.result.refunds, cancelled: done.removed, newProducts: done.result.newProducts.length };
  }

  return {
    async status() {
      const row = await live();
      if (!row) return null;
      const now = Date.parse(deps.now());
      const [first] = row.first_import_id
        ? await session.query<{ receipts: number; lines: number; at: Date; undone: Date | null }>(
            `select receipts, lines, imported_at as at, undone_at as undone from pos_imports where id = $1`, [row.first_import_id])
        : [];
      const [since] = await session.query<{ receipts: number; refunds: number }>(
        `select coalesce(sum(receipts), 0)::int as receipts, coalesce(sum(refunds), 0)::int as refunds from pos_imports
         where source = 'pos' and undone_at is null and imported_at >= $1 and ($2::bigint is null or id <> $2)`,
        [row.first_imported_at ?? row.connected_at, row.first_import_id],
      );
      const undoUntil = first ? new Date(first.at).getTime() + UNDO_MS : 0;
      const latest = await session.query<{ receipt: string; sold: Date; arrived: Date; product: string; quantity: string }>(
        `with r as (select r.id, r.pos_receipt_id, r.sold_at, i.imported_at from sales_receipts r join pos_imports i on i.id = r.import_id
                    where i.source = 'pos' and i.undone_at is null
                      and not exists (select 1 from sales_lines x where x.receipt_id = r.id and x.quantity < 0)
                    order by r.sold_at desc, r.id desc limit 1)
         select r.pos_receipt_id as receipt, r.sold_at as sold, r.imported_at as arrived, p.name as product, l.quantity
         from r join sales_lines l on l.receipt_id = r.id join products p on p.id = l.product_id order by l.id`,
      );
      return {
        provider: row.provider, store: row.store_name, storeId: row.store_id, keyEnds: row.key_ends, connectedAt: local(row.connected_at)!,
        imported: row.first_imported_at !== null,
        firstImport: first && !first.undone && undoUntil > now
          ? { id: Number(row.first_import_id), receipts: first.receipts, lines: first.lines, undoUntil: local(new Date(undoUntil))! }
          : null,
        lastSaleAt: local(row.last_sale_at), lastCheckAt: local(row.last_check_at), state: row.state, failingSince: local(row.failing_since),
        problem: row.last_problem, ownerTold: row.owner_told_at !== null, notification: row.notification_id !== null,
        sinceFirst: { receipts: since!.receipts, refunds: since!.refunds },
        lastReceipt: latest.length
          ? { receiptId: latest[0]!.receipt, soldAt: local(latest[0]!.sold)!, arrivedAt: local(latest[0]!.arrived)!, lines: latest.map((l) => ({ product: l.product, quantity: Number(l.quantity) })) }
          : null,
      };
    },

    async connect({ key, storeId }) {
      const given = typeof key === "string" ? key.trim() : "";
      if (given.length < 8 || given.length > 2000 || /\s/.test(given)) throw new Error("That does not look like a Loyverse key: copy it again from Access Tokens");
      if (await live()) throw new Error("A POS is already connected: disconnect it first");
      const sealed = sealKey(deps.secret, given);
      const stores = await deps.feedFor(given).stores();
      if (stores.kind === "refused") throw new Error("Loyverse did not accept this key: it may be cut short or deleted. Copy it again, or make a new one in Access Tokens");
      if (stores.kind === "failed") throw new Error(`${stores.reason}: try again in a minute`);
      const chosen = storeId ? stores.stores.find((s) => s.id === storeId) : stores.stores.length === 1 ? stores.stores[0] : undefined;
      if (storeId && !chosen) throw new Error("That store is not in this Loyverse account");
      if (!stores.stores.length) throw new Error("This Loyverse account has no store yet: add the shop in Loyverse first");
      if (!chosen && stores.stores.length > 1) return { kind: "stores", stores: stores.stores };
      await session.query(
        `insert into pos_connections (provider, store_id, store_name, sealed_key, key_ends, connected_at) values ('loyverse', $1, $2, $3, $4, $5)`,
        [chosen?.id ?? null, chosen?.name ?? null, sealed, given.slice(-4), deps.now()],
      );
      return { kind: "connected", store: chosen?.name ?? "Loyverse" };
    },

    async preview() {
      const row = await needLive();
      const receipts = await everything(row);
      const done = await apply(receipts, { dryRun: true });
      const first = done.kept.map((r) => r.soldAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
      const r = done.result;
      return {
        receipts: r.receipts, lines: r.lines, refunds: r.refunds, cancelled: done.cancelled, customAmounts: done.customAmounts,
        duplicates: r.duplicates, newProducts: r.newProducts.length, skipped: r.skipped.length, covers: r.covers, firstSale: first,
      };
    },

    async importFirst() {
      const row = await needLive();
      const askedAt = deps.now();
      // Claimed first, in one statement: a second tap (the phone and the computer, or a retry) is refused instead of
      // importing again, adding a second notification and leaving Undo pointing at the empty one (code review r1 I-4).
      const claimed = await session.query(
        `update pos_connections set first_imported_at = $2 where id = $1 and first_imported_at is null returning id`, [row.id, askedAt],
      );
      if (!claimed.length) throw new Error("The first import is already in, or running: refresh the page");
      let receipts: PosReceipt[];
      let done: Awaited<ReturnType<typeof apply>>;
      try {
        receipts = await everything(row);
        done = await apply(receipts);
      } catch (error) {
        await session.query(`update pos_connections set first_imported_at = null where id = $1 and first_import_id is null`, [row.id]);
        throw error;
      }
      await session.query(`update pos_connections set first_imported_at = $2, first_import_id = $3 where id = $1`, [row.id, deps.now(), done.result.importId]);
      await checked(row, receipts, true, new Date(Date.parse(askedAt)).toISOString());
      if (deps.notifyUrl) {
        const added = await feedOf(row).addSaleNotification(deps.notifyUrl);
        if (added.ok) await session.query(`update pos_connections set notification_id = $2 where id = $1`, [row.id, added.id]);
      }
      return { ...done.result, cancelled: done.cancelled, customAmounts: done.customAmounts };
    },

    async sync() {
      const row = await live();
      if (!row) return { ok: false, state: "not-connected", reason: "No POS is connected" };
      const since = row.synced_until ? new Date(row.synced_until.getTime() - OVERLAP_MS).toISOString() : null;
      return check(row, (feed) => feed.receipts({ updatedSince: since, storeId: row.store_id }));
    },

    async notified(rawBody) {
      const row = await live();
      if (!row) return { ok: false, state: "not-connected", reason: "No POS is connected" };
      let body: unknown = null;
      try {
        body = JSON.parse(rawBody);
      } catch {
        return { ok: false, state: "not-connected", reason: "Not a sale notification" };
      }
      const list = body && typeof body === "object" ? (body as { receipts?: unknown }).receipts : null;
      const numbers = [...new Set((Array.isArray(list) ? list : [])
        .map((r) => (r && typeof r === "object" ? (r as { receipt_number?: unknown }).receipt_number : null))
        .filter((n): n is string => typeof n === "string" && n.length > 0 && n.length <= 60))].slice(0, 100);
      if (!numbers.length) return { ok: true, receipts: 0, lines: 0, refunds: 0, cancelled: 0, newProducts: 0 };
      return check(row, (feed) => feed.receiptsByNumber(numbers), false);
    },

    async replaceKey(key) {
      const row = await needLive();
      const given = typeof key === "string" ? key.trim() : "";
      if (given.length < 8 || given.length > 2000 || /\s/.test(given)) throw new Error("That does not look like a Loyverse key: copy it again from Access Tokens");
      const stores = await deps.feedFor(given).stores();
      if (stores.kind === "refused") throw new Error("Loyverse did not accept this key: it may be cut short or deleted. Copy it again, or make a new one in Access Tokens");
      if (stores.kind === "failed") throw new Error(`${stores.reason}: try again in a minute`);
      if (row.store_id && !stores.stores.some((s) => s.id === row.store_id)) throw new Error(`This key is for another Loyverse account: ${row.store_name ?? "the store"} is not in it`);
      await session.query(
        `update pos_connections set sealed_key = $2, key_ends = $3, state = 'connected', refusals = 0, failing_since = null, last_problem = null, owner_told_at = null where id = $1`,
        [row.id, sealKey(deps.secret, given), given.slice(-4)],
      );
      const fresh = (await live())!;
      if (!fresh.notification_id && deps.notifyUrl && fresh.first_imported_at) {
        const added = await deps.feedFor(given).addSaleNotification(deps.notifyUrl);
        if (added.ok) await session.query(`update pos_connections set notification_id = $2 where id = $1`, [row.id, added.id]);
      }
      return this.sync();
    },

    async undo() {
      const row = await needLive();
      if (!row.first_import_id) throw new Error("There is no first import to undo");
      const now = deps.now();
      // All or nothing, checked on the server (a tab left open overnight still shows the button): review r2 #2.
      const done = await session.transaction(async (tx) => {
        const [first] = await tx.query<{ at: Date; undone: Date | null }>(
          `select imported_at as at, undone_at as undone from pos_imports where id = $1`, [row.first_import_id],
        );
        if (!first || first.undone) throw new Error("The first import was already undone");
        if (Date.parse(now) - new Date(first.at).getTime() > UNDO_MS) throw new Error("Undo works for 24 hours after the first import, and that is past. Disconnect keeps the sales already in.");
        const imports = await tx.query<{ id: number }>(
          `select id from pos_imports where source = 'pos' and undone_at is null and id >= $1 order by id desc`, [row.first_import_id],
        );
        let receipts = 0;
        let lines = 0;
        for (const i of imports) {
          const one = await salesFor(tx, { retail: true }).undoImport(Number(i.id), now);
          receipts += one.receipts;
          lines += one.lines;
        }
        await tx.query(`update pos_connections set sealed_key = null, notification_id = null, disconnected_at = $2 where id = $1`, [row.id, now]);
        return { receipts, lines };
      });
      if (row.notification_id) await removeNotification(row);
      return done;
    },

    async disconnect() {
      const row = await needLive();
      if (row.notification_id) await removeNotification(row);
      await session.query(`update pos_connections set sealed_key = null, notification_id = null, disconnected_at = $2 where id = $1`, [row.id, deps.now()]);
    },
  };
}
