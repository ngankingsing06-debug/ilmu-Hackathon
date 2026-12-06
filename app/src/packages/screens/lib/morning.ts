/**
 * The night run and the morning line (ticket real-shop/13, spec "Daily jobs", screen 17).
 *
 * - The morning line is worked out from the Buy page's own call (`whatToBuy`, the lead-time reorder on the
 *   projected stock, ticket 08), the quote requests one tap would send (`previewQuotes`, the same rules as
 *   "Ask Suppliers for quotes") and Ready to order (`board`), so the push, the home page and the Buy page
 *   always show the same numbers: "3 items run out by Thu (sales to Sun). 3 quote requests are ready. 1 reply
 *   needs you."
 * - The night run (and a run after a sales upload) refreshes the Buy list's drafts and logs what is ready;
 *   it decides and sends nothing.
 * - The morning push sends the line to the Owner's phones once a day (claimed in `job_runs`). Whatever
 *   happens to the push, the home page shows the line first and says whether it reached a phone.
 */
import { agentEventsFor } from "../../agent-events/index.js";
import { OWNER, type Db } from "../../db/index.js";
import type { AlertLocale, Alerts, Delivery } from "../../push/index.js";
import type { OwnerNegotiationLoop } from "./negotiation-loop.js";
import type { ReadyToOrder } from "../../negotiation-loop/index.js";
import type { OwnerBuy } from "./types.js";

export type { AlertLocale };

/** The numbers in the line. */
export interface MorningCounts {
  /** Items whose stock runs out before their order can arrive (the Buy page's "Short before this order arrives"). */
  short: number;
  /** The latest day one of them runs out (null when none). */
  by: string | null;
  /** That day is already past: on the projected stock they have run out (sales since the last import). */
  out: boolean;
  /** Items on the Buy list's draft orders. */
  items: number;
  /** Quote requests one tap on "Ask Suppliers for quotes" would send now (one per Supplier). */
  requests: number;
  /** Offers waiting for the Owner's Yes, and orders handed to them with a reason. */
  needsYou: number;
  /** The last day the sales imports cover ("sales to Sun"); null before the first import. */
  salesTo: string | null;
}

export interface MorningLine {
  counts: MorningCounts;
  title: string;
  text: string;
  /** "Open the list": the Buy page. */
  url: string;
}

/** Whether this morning's line reached a phone (the home page's caption under the line). */
export type MorningPush =
  | { state: "delivered"; at: string; devices: number }
  | { state: "not_delivered"; at: string; reasons: string[] }
  | { state: "not_yet" };

export interface MorningJobResult {
  /** False when the morning push already ran today (a second cron call sends nothing). */
  ran: boolean;
  line: MorningLine;
  delivery: Delivery | null;
}

export interface NightJobResult {
  ran: boolean;
  counts: MorningCounts;
}

const WEEKDAY: Record<AlertLocale, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }),
  zh: new Intl.DateTimeFormat("zh-CN", { weekday: "short", timeZone: "UTC" }),
  ms: new Intl.DateTimeFormat("ms-MY", { weekday: "long", timeZone: "UTC" }),
};
const weekday = (locale: AlertLocale, day: string) => WEEKDAY[locale].format(new Date(`${day}T00:00:00Z`));

/** The line in the Owner's language (en, zh, ms): screen 17's wording. */
export function morningText(counts: MorningCounts, locale: AlertLocale): { title: string; text: string } {
  const n = counts;
  const day = (d: string) => weekday(locale, d);
  if (locale === "zh") {
    const first = n.short > 0 ? (n.out ? `${n.short} 件商品已经卖完` : `${n.short} 件商品到${day(n.by!)}会卖完`) : n.items > 0 ? `${n.items} 件商品需要补货` : "库存够到下次到货";
    const sales = n.salesTo ? `（销售数据到${day(n.salesTo)}）。` : "（还没有导入销售）。";
    return {
      title: "早上好",
      text: first + sales + (n.requests > 0 ? `已备好 ${n.requests} 份询价。` : "") + (n.needsYou > 0 ? `${n.needsYou} 条回复等你处理。` : ""),
    };
  }
  if (locale === "ms") {
    const first = n.short > 0 ? (n.out ? `${n.short} barang sudah habis` : `${n.short} barang habis menjelang ${day(n.by!)}`) : n.items > 0 ? `${n.items} barang perlu dipesan semula` : "Stok cukup hingga penghantaran seterusnya";
    const sales = n.salesTo ? ` (jualan hingga ${day(n.salesTo)}).` : " (belum ada jualan diimport).";
    return {
      title: "Selamat pagi",
      text: first + sales + (n.requests > 0 ? ` ${n.requests} permintaan sebut harga sedia.` : "") + (n.needsYou > 0 ? ` ${n.needsYou} balasan perlukan anda.` : ""),
    };
  }
  const items = (k: number) => `${k} item${k === 1 ? "" : "s"}`;
  const first = n.short > 0 ? (n.out ? `${items(n.short)} ${n.short === 1 ? "has" : "have"} run out` : `${items(n.short)} run${n.short === 1 ? "s" : ""} out by ${day(n.by!)}`) : n.items > 0 ? `${items(n.items)} to reorder` : "Stock covers the next deliveries";
  const sales = n.salesTo ? ` (sales to ${day(n.salesTo)}).` : " (no sales imported yet).";
  const requests = n.requests === 1 ? " 1 quote request is ready." : n.requests > 1 ? ` ${n.requests} quote requests are ready.` : "";
  const needs = n.needsYou === 1 ? " 1 reply needs you." : n.needsYou > 1 ? ` ${n.needsYou} replies need you.` : "";
  return { title: "Good morning", text: first + sales + requests + needs };
}

/** The counts from the Buy page's result, the requests one tap would send, and Ready to order. */
export function morningCounts(buy: OwnerBuy, requests: number, board: Pick<ReadyToOrder, "ready" | "held">, today: string): MorningCounts {
  const by = buy.short.map((s) => s.firstShortOn).sort().at(-1) ?? null;
  return {
    short: buy.short.length,
    by,
    out: by !== null && by < today,
    items: buy.orders.flatMap((o) => o.lines).filter((l) => l.quantity > 0).length,
    requests,
    needsYou: board.ready.length + board.held.length,
    salesTo: buy.salesTo ?? null,
  };
}

export interface MorningContext {
  db: Db;
  /** "2026-12-07T07:30:00+08:00" (Malaysia). */
  now: () => string;
  today: () => string;
  /** The Buy page's call (the shop's `owner().whatToBuy()`). */
  whatToBuy: () => Promise<OwnerBuy>;
  negotiation: () => OwnerNegotiationLoop;
  alerts: () => Alerts;
}

export interface Morning {
  /** The line now, in `locale` (the home page; the push sends the same). */
  line(locale: AlertLocale): Promise<MorningLine>;
  /** This morning's push: delivered, not delivered (and why), or not run yet today. */
  push(): Promise<MorningPush>;
  /**
   * The night run (cron, 02:00) or the run after a sales upload (`trigger: "upload"`, every time): the Buy
   * list's drafts made again on the projected stock, what is ready logged as `planned`. Nothing is sent.
   */
  night(options?: { trigger?: "cron" | "upload" }): Promise<NightJobResult>;
  /** The morning push (cron, 07:30): once a day, to the Owner's phones, each in its own language. */
  morningPush(): Promise<MorningJobResult>;
}

const SHORT_DATE = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replace(",", "");

export function morningFor(ctx: MorningContext): Morning {
  const o = () => ctx.db.as(OWNER);

  async function counts(): Promise<MorningCounts> {
    const buy = await ctx.whatToBuy();
    const loop = ctx.negotiation();
    const [preview, board] = await Promise.all([loop.previewQuotes(), loop.board()]);
    return morningCounts(buy, preview.requests.length, board, ctx.today());
  }

  const lineFrom = (c: MorningCounts, locale: AlertLocale): MorningLine => ({ counts: c, ...morningText(c, locale), url: "/owner/buy" });

  /** Claims today's run of `job`: false when it already ran (or is running) today. */
  async function claim(job: "night" | "morning"): Promise<boolean> {
    const rows = await o().query(`insert into job_runs (job, day, started_at) values ($1, $2, $3) on conflict (job, day) do nothing returning day`, [job, ctx.today(), ctx.now()]);
    return rows.length === 1;
  }
  const finish = (job: "night" | "morning", result: object) =>
    o().query(`update job_runs set finished_at = $3, result = $4 where job = $1 and day = $2`, [job, ctx.today(), ctx.now(), JSON.stringify(result)]);

  return {
    async line(locale) {
      return lineFrom(await counts(), locale);
    },

    async push() {
      const [row] = await o().query<{ finished_at: string | Date | null; result: { delivered?: number; devices?: number; reasons?: string[] } }>(
        `select finished_at, result from job_runs where job = 'morning' and day = $1`,
        [ctx.today()],
      );
      if (!row || row.finished_at === null) return { state: "not_yet" };
      const at = new Date(row.finished_at).toISOString();
      const r = row.result;
      if ((r.delivered ?? 0) > 0) return { state: "delivered", at, devices: r.delivered! };
      return { state: "not_delivered", at, reasons: r.reasons?.length ? r.reasons : ["No phone has morning alerts on"] };
    },

    async night({ trigger = "cron" } = {}) {
      if (trigger === "cron" && !(await claim("night"))) {
        const [row] = await o().query<{ result: { counts?: MorningCounts } }>(`select result from job_runs where job = 'night' and day = $1`, [ctx.today()]);
        return { ran: false, counts: row?.result.counts ?? (await counts()) };
      }
      const c = await counts();
      await agentEventsFor(o()).record({
        kind: "planned", by: "agent", at: ctx.now(),
        counts: { items: c.items, short: c.short, requests: c.requests },
        reason: c.salesTo ? `Based on sales to ${SHORT_DATE(c.salesTo)}` : "No sales imported yet",
      });
      if (trigger === "cron") await finish("night", { counts: c });
      return { ran: true, counts: c };
    },

    async morningPush() {
      if (!(await claim("morning"))) {
        const c = await counts();
        return { ran: false, line: lineFrom(c, "en"), delivery: null };
      }
      const c = await counts();
      const delivery = await ctx.alerts().send({
        to: "owner",
        message: (locale) => {
          const line = lineFrom(c, locale);
          return { title: line.title, body: line.text, url: line.url, tag: "morning" };
        },
        // Stale by midday: a phone that was off all morning does not get it in the afternoon.
        options: { ttlSeconds: 4 * 3600, urgency: "normal" },
        at: ctx.now(),
      });
      const reasons = delivery.devices === 0 ? ["No phone has morning alerts on"] : [...delivery.reasons, ...(delivery.gone > 0 ? ["A phone's alerts were switched off or the app was removed: turn them on again"] : [])];
      await finish("morning", { counts: c, devices: delivery.devices, delivered: delivery.delivered, failed: delivery.failed, gone: delivery.gone, reasons });
      return { ran: true, line: lineFrom(c, "en"), delivery };
    },
  };
}
