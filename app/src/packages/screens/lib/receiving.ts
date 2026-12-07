import type { Bakery } from "../../day/index.js";
import type { Actor } from "../../db/index.js";
import { packsPerCase, type DeliveryLineView } from "../../receiving/index.js";
import type { DemoDelivery } from "./demo-deliveries.js";
import { RETURN_METHODS, type ExpectedDelivery, type ReturnMethod, type StaffDelivery, type StaffDeliveryLine, type StaffReceiving } from "./types.js";
import type { VisionMemory } from "./vision-memory.js";
import { CAMERA_REF, MAX_DATA_URI } from "./vision-route.js";
import type { Photo } from "../../vision/index.js";

/**
 * What the screens remember about a Delivery beyond the database: which open Delivery a demo
 * Delivery is, what the invoice said before Staff chose, and choices the backend cannot store yet
 * (arrived number, return method). Lives as long as the demo store's data (reset clears it).
 */
export interface DeliveryMemory {
  deliveryId: number;
  /** The day it was received (the Owner's Today counts that day's Deliveries). */
  day: string;
  startedAt: number;
  closedAt: number | null;
  /** Time spent on this Delivery: gaps longer than IDLE_MS (the screen left alone) count as IDLE_MS. */
  activeMs: number;
  lastAt: number;
  invoice: { photoRef: string | null; skipped: boolean; unreadable: string | null; unmatched: string[] };
  /** Line id → the quantity the invoice showed (null: not shown) or "order"/"added" for lines Staff made. */
  origin: Map<number, { from: "invoice"; quantity: number | null } | { from: "order" | "added" }>;
  arrived: Map<number, number>;
  goodsPhotos: string[];
  returnMethods: Record<number, ReturnMethod>;
  /** Line id → the text the AI read off its label (the date set by hand clears it). */
  textSeen: Map<number, string>;
}

export interface ReceivingContext {
  deliveries: DemoDelivery[];
  memory: Map<string, DeliveryMemory>;
  vision: VisionMemory;
  /** Own camera photos go to the real model (vision-route.ts). */
  cameraAi: boolean;
  manual?: boolean;
  today: string;
  now: () => string;
  supplierId: (name: string) => number | undefined;
  ingredientId: (name: string) => number | undefined;
  /** Ingredient name → unit, for every ingredient the shop buys. */
  units: Record<string, string>;
}

/** The most a phone sends for one Delivery: older goods photos are dropped. */
const MAX_GOODS_PHOTOS = 5;
/** "Your time" counts what Staff spent on the Delivery, not the lunch break between two steps. */
const IDLE_MS = 2 * 60_000;
/** More than any bakery Delivery holds; stops a forged number reaching the database. */
const MAX_QUANTITY = 100_000;
/** More than this × the order is a typing error (the database's own check, migration 0036). */
const OVER_ORDER_FACTOR = 1.5;

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const STATUS_TO_SUGGESTION = { accept_suggested: "accept", needs_inspection: "check", reject_suggested: "reject" } as const;

/** "Eggs" and "egg tray", "Cream" and "whipping cream": the photo's item is this ingredient. */
const sameThing = (item: string, ingredient: string) => {
  const stem = (s: string) => s.toLowerCase().replace(/(ies|es|s)$/, "");
  return item.toLowerCase().includes(stem(ingredient)) || ingredient.toLowerCase().includes(stem(item));
};

export function staffReceiving(bakery: Bakery, actor: Actor, ctx: ReceivingContext): StaffReceiving {
  const receiving = () => bakery.receiving(actor);

  const demo = (key: string) => {
    const d = ctx.deliveries.find((x) => x.key === key);
    if (!d) throw new Error(`No Delivery "${key}" is expected today`);
    return d;
  };

  /**
   * A photo this Delivery may get: one of its sample photos, or a camera photo name. A camera photo
   * may carry its picture (a shrunk JPEG), which only the real model reads.
   */
  function photo(key: string, ref: string, dataUri?: string): Photo {
    const { samples } = demo(key);
    const known = [...samples.invoice, ...samples.goods, ...Object.values(samples.labels).flat()].some((p) => p.ref === ref);
    if (!known && !CAMERA_REF.test(ref)) throw new Error("That photo is not one this phone took. Take the photo again.");
    if (!dataUri || known || !ctx.cameraAi) return { ref };
    if (!dataUri.startsWith("data:image/jpeg;base64,") || dataUri.length > MAX_DATA_URI) throw new Error("That photo could not be sent. Take it again.");
    return { ref, dataUri };
  }

  function checkQuantity(ingredient: string, quantity: number, what: string) {
    if (!(Number.isFinite(quantity) && quantity > 0)) throw new Error(`${what} Enter more than 0`);
    if (quantity > MAX_QUANTITY) throw new Error(`${what} That is too many: at most ${MAX_QUANTITY}`);
    if (ctx.units[ingredient] === "pcs" && !Number.isInteger(quantity)) throw new Error(`${ingredient} are counted whole`);
  }

  /**
   * A Delivery for one of the shop's orders: more than 1.5 × what was ordered is refused when it is counted,
   * in the words the database uses when the line is confirmed (migration 0036). Refused here, Staff never see
   * "Accepted" first and the refusal after (review r2 nit).
   */
  function againstOrder(key: string, ingredient: string, arrived: number) {
    const d = demo(key);
    if (d.orderId === undefined) return;
    const ordered = d.items.find((i) => i.ingredient === ingredient)?.ordered ?? 0;
    if (ordered > 0 && arrived > ordered * OVER_ORDER_FACTOR) {
      throw new Error(`${ingredient}: ${Number(arrived)} arrived but ${Number(ordered)} were ordered. More than 1.5 × the order is a typing error: count again`);
    }
  }

  async function ensureOpen(key: string): Promise<DeliveryMemory> {
    const existing = ctx.memory.get(key);
    if (existing) {
      if (existing.closedAt === null) {
        const now = Date.now();
        existing.activeMs += Math.min(now - existing.lastAt, IDLE_MS);
        existing.lastAt = now;
      }
      return existing;
    }
    const d = demo(key);
    if (d.done) throw new Error("This Delivery was already booked in");
    const supplierId = ctx.supplierId(d.supplier);
    if (supplierId === undefined) throw new Error(`Unknown Supplier ${d.supplier}`);
    const deliveryId = await receiving().start({ supplierId, receivedAt: ctx.now(), purchaseOrderId: d.orderId ?? null });
    const memory: DeliveryMemory = {
      deliveryId,
      day: ctx.today,
      startedAt: Date.now(),
      closedAt: null,
      activeMs: 0,
      lastAt: Date.now(),
      invoice: { photoRef: null, skipped: false, unreadable: null, unmatched: [] },
      origin: new Map(),
      arrived: new Map(),
      goodsPhotos: [],
      returnMethods: {},
      textSeen: new Map(),
    };
    ctx.memory.set(key, memory);
    return memory;
  }

  async function openMemory(key: string): Promise<DeliveryMemory> {
    const m = await ensureOpen(key);
    if (m.closedAt !== null) throw new Error("This Delivery is already closed");
    return m;
  }

  function aiOf(m: DeliveryMemory, l: DeliveryLineView): StaffDeliveryLine["ai"] {
    if (!l.aiStatus) return null;
    // The "Right product?" check wrote its finding on the line: it speaks louder than how the package looked.
    if (l.aiDefects?.startsWith("Wrong product:")) return { status: l.aiStatus, defects: [], evidence: l.aiDefects, defective: null, product: "wrong" };
    if (l.aiDefects?.startsWith("Label not readable")) return { status: l.aiStatus, defects: [], evidence: l.aiDefects, defective: null, product: "unreadable" };
    // Over every photo that showed this item (2026-12-08: the latest photo alone hid a torn bag an earlier one
    // showed): the worst look speaks, and the damaged packs add up, as each photo shows other goods.
    const RANK = { fresh: 0, questionable: 1, spoiled: 2 } as const;
    const sightings = m.goodsPhotos.flatMap((ref) => (ctx.vision.condition(ref)?.items ?? []).filter((i) => sameThing(i.name, l.ingredient)).map((i) => ({ ...i, ref })));
    if (sightings.length) {
      const worst = sightings.reduce((a, b) => (RANK[b.status] > RANK[a.status] ? b : a));
      const counted = sightings.filter((s) => s.countDefective !== null);
      return {
        status: worst.status,
        defects: [...new Set(sightings.flatMap((s) => s.defects))],
        evidence: worst.evidence,
        defective: counted.length ? counted.reduce((n, s) => n + (s.countDefective ?? 0), 0) : null,
        photo: worst.ref,
      };
    }
    return { status: l.aiStatus, defects: l.aiDefects ? [l.aiDefects] : [], evidence: "", defective: null };
  }

  /**
   * Packs of a line the goods photos show (2026-12-08). Per photo the largest count the model gave for it
   * (it may write one product twice); over photos they add up: each photo shows other goods.
   */
  function countedOf(m: DeliveryMemory, ingredient: string, unit: string): StaffDeliveryLine["counted"] {
    if (unit !== "pcs" && unit !== "") return null;
    let packs = 0, cases = 0, perCase: number | null = null, seen = false;
    for (const ref of m.goodsPhotos) {
      let best: { packs: number; cases: number; per: number | null } | null = null;
      for (const item of ctx.vision.condition(ref)?.items ?? []) {
        if (!item.countVisible || !sameThing(item.name, ingredient)) continue;
        const per = packsPerCase(item.labelText);
        const here = { packs: item.countVisible * (per ?? 1), cases: per ? item.countVisible : 0, per };
        if (!best || here.packs > best.packs) best = here;
      }
      if (!best) continue;
      seen = true;
      packs += best.packs;
      cases += best.cases;
      perCase = best.per ?? perCase;
    }
    return seen ? { packs, cases: cases || null, perCase: cases ? perCase : null } : null;
  }

  async function view(key: string): Promise<StaffDelivery> {
    const d = demo(key);
    const m = await ensureOpen(key);
    const raw = await receiving().get(m.deliveryId);
    const ordered = (name: string) => d.items.find((i) => i.ingredient === name)?.ordered ?? null;

    const lines: StaffDeliveryLine[] = raw.lines.map((l) => {
      const origin = m.origin.get(l.id) ?? { from: "added" as const };
      const order = ordered(l.ingredient);
      const invoiceQuantity = origin.from === "invoice" ? origin.quantity : null;
      let choices: number[] = [];
      let arrived: number | null;
      if (l.status === "confirmed") {
        arrived = l.deliveredQuantity;
      } else if (origin.from === "invoice") {
        if (invoiceQuantity === null) choices = order === null ? [] : [order];
        else if (order !== null && order !== invoiceQuantity) choices = [invoiceQuantity, order];
        arrived = m.arrived.get(l.id) ?? (choices.length ? null : invoiceQuantity);
      } else if (ctx.manual && origin.from === "order" && order !== null) {
        choices = [order];
        arrived = m.arrived.get(l.id) ?? null;
      } else {
        arrived = m.arrived.get(l.id) ?? l.deliveredQuantity;
      }
      const ai = aiOf(m, l);
      const aiState: StaffDeliveryLine["aiState"] = ctx.manual ? "waiting" : ai ? "ready" : m.goodsPhotos.length > 0 ? "failed" : "waiting";
      return {
        id: l.id,
        ingredient: l.ingredient,
        unit: ctx.units[l.ingredient] ?? "",
        ordered: order,
        needsExpiry: d.items.find((i) => i.ingredient === l.ingredient)?.needsExpiry !== false,
        invoiceQuantity,
        arrived,
        choices,
        aiState,
        ai,
        counted: ctx.manual ? null : countedOf(m, l.ingredient, ctx.units[l.ingredient] ?? ""),
        suggestion: l.status === "confirmed" || l.status === "pending" ? (aiState === "failed" ? "check" : null) : STATUS_TO_SUGGESTION[l.status],
        spotCheck: false,
        decided: l.status === "confirmed" ? { accepted: l.acceptedQuantity ?? 0, rejected: l.rejectedQuantity ?? 0 } : null,
        expiryDate: l.expiryDate,
        textSeen: l.expiryDate === null ? null : (m.textSeen.get(l.id) ?? null),
        expiredOnArrival: l.expiryDate !== null && l.expiryDate < ctx.today,
      };
    });

    // One fresh-looking item per Delivery is opened before it may be accepted (interaction-design §3.4).
    const fresh = lines.filter((l) => l.ai?.status === "fresh");
    if (fresh.length) fresh[m.deliveryId % fresh.length]!.spotCheck = true;

    const closed = m.closedAt !== null;
    return {
      key,
      today: ctx.today,
      supplier: d.supplier,
      closed,
      invoice: m.invoice,
      goodsPhotos: m.goodsPhotos,
      photoReadings: ctx.manual ? [] : m.goodsPhotos.map((ref) => {
        const reading = ctx.vision.condition(ref);
        return {
          ref,
          read: reading !== undefined,
          note: reading?.hiddenOrUnclear ?? "",
          items: (reading?.items ?? []).filter((i) => i.countVisible !== 0).map((i) => ({
            name: lines.find((l) => sameThing(i.name, l.ingredient))?.ingredient ?? i.name,
            onDelivery: lines.some((l) => sameThing(i.name, l.ingredient)),
            count: i.countVisible, defective: i.countDefective, status: i.status, defects: i.defects, evidence: i.evidence,
            label: i.labelText ?? null,
          })),
        };
      }),
      lines,
      samples: d.samples,
      addable: Object.keys(ctx.units).filter((n) => !lines.some((l) => l.ingredient === n)),
      returnMethods: m.returnMethods,
      cameraAi: ctx.cameraAi,
      manual: ctx.manual,
      operatingSeconds: closed ? Math.round(m.activeMs / 1000) : null,
      remaining: ctx.deliveries.filter((x) => x.key !== key && (ctx.memory.get(x.key)?.closedAt ?? null) === null).length,
    };
  }

  async function lineOf(key: string, lineId: number) {
    const v = await view(key);
    const l = v.lines.find((x) => x.id === lineId);
    if (!l) throw new Error(`That item is not on this Delivery`);
    return l;
  }

  return {
    async today(): Promise<ExpectedDelivery[]> {
      return ctx.deliveries.map((d) => {
        const m = ctx.memory.get(d.key);
        return {
          key: d.key,
          supplier: d.supplier,
          items: d.items.map((i) => ({ ...i, unit: ctx.units[i.ingredient] ?? "" })),
          state: !m ? (d.done ? "done" : "not_started") : m.closedAt !== null ? "done" : "in_progress",
        };
      });
    },

    open: view,

    async readInvoice(key, photoRef, dataUri) {
      if (ctx.manual) throw new Error("Use the delivery note and confirm quantities by hand");
      const m = await openMemory(key);
      const before = new Set((await receiving().get(m.deliveryId)).lines.map((l) => l.id));
      const outcome = await receiving().readInvoice(m.deliveryId, photo(key, photoRef, dataUri));
      m.invoice = { photoRef, skipped: false, unreadable: outcome.unreadable ?? null, unmatched: outcome.unmatched };
      if (!outcome.unreadable) {
        for (const l of (await receiving().get(m.deliveryId)).lines) {
          if (l.status === "confirmed") continue;
          if (!before.has(l.id) || m.origin.get(l.id)?.from === "invoice") {
            m.origin.set(l.id, { from: "invoice", quantity: l.deliveredQuantity });
            m.arrived.delete(l.id);
          }
        }
      }
      return view(key);
    },

    async skipInvoice(key) {
      const m = await openMemory(key);
      const existing = (await receiving().get(m.deliveryId)).lines.map((l) => l.ingredient);
      for (const item of demo(key).items) {
        if (existing.includes(item.ingredient)) continue;
        const id = ctx.ingredientId(item.ingredient);
        if (id === undefined) continue;
        const lineId = await receiving().addLine(m.deliveryId, { ingredientId: id, deliveredQuantity: item.ordered });
        m.origin.set(lineId, { from: "order" });
      }
      m.invoice = { photoRef: null, skipped: true, unreadable: null, unmatched: [] };
      return view(key);
    },

    async chooseArrived(key, lineId, arrived) {
      const m = await openMemory(key);
      const l = await lineOf(key, lineId);
      if (l.decided) throw new Error(`${l.ingredient} is already decided. Change the decision first`);
      if (l.choices.length === 0) throw new Error(`${l.ingredient}: invoice and order agree, nothing to pick`);
      // One of the two numbers, or what Staff counted when neither is right ("Other…").
      if (!l.choices.includes(arrived)) {
        checkQuantity(l.ingredient, arrived, "How many arrived?");
        // A typed count far above both papers is a slip of the finger, and it would sit in stock for
        // weeks (r7 I-4): more than twice the larger of invoice and order is refused.
        const most = Math.max(...l.choices);
        if (arrived > 2 * most) throw new Error(`${arrived} is more than twice what the invoice or order says (${most}). Count again`);
      }
      againstOrder(key, l.ingredient, arrived);
      m.arrived.set(lineId, arrived);
      return view(key);
    },

    async removeLine(key, lineId) {
      const m = await openMemory(key);
      const l = await lineOf(key, lineId);
      if (l.decided) throw new Error(`${l.ingredient} is already decided: change the decision instead`);
      await receiving().removeLine(lineId);
      m.origin.delete(lineId);
      m.arrived.delete(lineId);
      m.textSeen.delete(lineId);
      return view(key);
    },

    async addItem(key, { ingredient, quantity }) {
      const m = await openMemory(key);
      const id = ctx.ingredientId(ingredient);
      if (id === undefined) throw new Error(`Unknown item: ${ingredient}`);
      checkQuantity(ingredient, quantity, "How many arrived?");
      againstOrder(key, ingredient, quantity);
      const lineId = await receiving().addLine(m.deliveryId, { ingredientId: id, deliveredQuantity: quantity });
      m.origin.set(lineId, { from: "added" });
      return view(key);
    },

    async photographGoods(key, photoRef, dataUri) {
      const m = await openMemory(key);
      const evidence = photo(key, photoRef, dataUri);
      if (!ctx.manual) await receiving().inspectGoods(m.deliveryId, evidence);
      m.goodsPhotos = [...m.goodsPhotos.filter((r) => r !== photoRef), photoRef].slice(-MAX_GOODS_PHOTOS);
      return view(key);
    },

    async removeGoodsPhoto(key, photoRef) {
      const m = await openMemory(key);
      if (!m.goodsPhotos.includes(photoRef)) return view(key);
      m.goodsPhotos = m.goodsPhotos.filter((r) => r !== photoRef);
      if (!ctx.manual) {
        // What the lines show must be what the photos left show: forget all, then apply those again (from memory).
        await receiving().clearInspection(m.deliveryId);
        for (const ref of m.goodsPhotos) await receiving().inspectGoods(m.deliveryId, { ref });
      }
      return view(key);
    },

    async decide(key, lineId, rejected) {
      await openMemory(key);
      const l = await lineOf(key, lineId);
      if (l.arrived === null) throw new Error(`${l.ingredient}: pick how many arrived first`);
      if (!(Number.isFinite(rejected) && rejected >= 0 && rejected <= l.arrived)) {
        throw new Error(`${l.ingredient}: reject between 0 and ${l.arrived}`);
      }
      if (ctx.manual && !Number.isInteger(rejected)) throw new Error("Enter a whole number of selling packs");
      await receiving().confirmLine(lineId, { rejectedQuantity: rejected, deliveredQuantity: l.arrived });
      return view(key);
    },

    async readLabel(key, lineId, photoRef, dataUri) {
      if (ctx.manual) throw new Error("Read the expiry label and enter the date by hand");
      const m = await openMemory(key);
      await lineOf(key, lineId);
      const p = photo(key, photoRef, dataUri);
      const { legible } = await receiving().readExpiry(lineId, p);
      const text = legible ? ctx.vision.expiry(p.ref)?.dateTextSeen.trim() : "";
      if (text) m.textSeen.set(lineId, text);
      else m.textSeen.delete(lineId);
      return { legible, delivery: await view(key) };
    },

    async setExpiry(key, lineId, date) {
      const m = await openMemory(key);
      await lineOf(key, lineId);
      // Round trip: "2026-02-31" parses in JavaScript but is not a day on the calendar.
      const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
      if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new Error("Enter a real date");
      if (date > addDays(ctx.today, 3 * 366) || date < addDays(ctx.today, -366)) throw new Error("That date is years away. Check the label again");
      await receiving().setExpiry(lineId, date);
      m.textSeen.delete(lineId);
      return view(key);
    },

    async close(key, returnMethods) {
      const m = await openMemory(key);
      const v = await view(key);
      if (v.lines.length === 0) throw new Error("Nothing on this Delivery yet");
      const expired = v.lines.filter((l) => l.expiredOnArrival && (l.decided?.accepted ?? l.arrived ?? 0) > 0);
      if (expired.length) throw new Error(`${expired.map((l) => l.ingredient).join(", ")}: expired before today. Reject it, or fix the date`);
      const open = v.lines.filter((l) => !l.decided);
      if (open.length) throw new Error(`Decide ${open.map((l) => l.ingredient).join(", ")} first`);
      // Only items that need a date (butter, cream): moulds and boxes are booked in without one (ticket real-shop/07).
      const dated = (ingredient: string) => demo(key).items.find((i) => i.ingredient === ingredient)?.needsExpiry !== false;
      const undated = ctx.manual ? v.lines.filter((l) => l.decided!.accepted > 0 && !l.expiryDate && dated(l.ingredient)) : [];
      if (undated.length) throw new Error(`Enter the expiry date for ${undated.map((l) => l.ingredient).join(", ")} before adding it to stock`);
      const methods: Record<number, ReturnMethod> = {};
      for (const l of v.lines.filter((x) => x.decided!.rejected > 0)) {
        const method = returnMethods[l.id];
        if (!method || !(RETURN_METHODS as readonly string[]).includes(method)) {
          throw new Error(`${l.ingredient}: choose Back to driver or Claim later`);
        }
        methods[l.id] = method;
      }
      await receiving().close(m.deliveryId);
      m.returnMethods = methods;
      m.closedAt = Date.now();
      return view(key);
    },
  };
}
