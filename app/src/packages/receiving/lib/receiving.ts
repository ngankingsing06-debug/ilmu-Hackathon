import { BAKERY_TIME_ZONE, type Session } from "../../db/index.js";
import { suggestVerdict } from "../../inspection/index.js";
import type { Vision } from "../../vision/index.js";
import type { DeliveryLineView, DeliveryView, InvoiceOutcome, Receiving } from "../index.js";
import { closestLine, labelCheck } from "./label-check.js";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, " ").replace(/(^|\s)\.|\.(\s|$)/g, " ").trim();

/** "Strawberries" and "strawberry", "eggs" and "egg" are the same word here. */
function singular(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(s|x|ch|sh|o)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}
const words = (s: string) => norm(s).split(" ").filter(Boolean).map(singular);

/**
 * Words an invoice adds to an ingredient's name without making it another product: sizes, grades,
 * packaging, counts ("Eggs Gred A (10 trays)", "Fresh cream 1L"). Any other word ("Peanut butter",
 * "Cream cheese") may be a different product, so a person decides.
 */
const MODIFIERS = new Set(
  [
    "grade", "gred", "a", "b", "c", "aa", "aaa", "size", "large", "medium", "small", "big", "fresh", "segar", "new",
    "pack", "pkt", "packet", "ctn", "carton", "box", "tray", "bag", "sack", "btl", "bottle", "tin", "can", "punnet",
    "bundle", "unit", "pcs", "pc", "biji", "kg", "g", "gm", "l", "ml", "ltr", "litre", "liter", "x", "local", "import",
    "imported", "premium", "per", "each", "ea",
  ].map(singular),
);
const isModifier = (w: string) => MODIFIERS.has(w) || /^\d+(\.\d+)?[a-z]*$/.test(w);

/** Where `name` appears as whole words inside `text`: what is left of `text` around it, or null. */
function leftAround(text: string[], name: string[]): string[] | null {
  if (!name.length || name.length > text.length) return null;
  for (let i = 0; i + name.length <= text.length; i++) {
    if (name.every((w, k) => text[i + k] === w)) return [...text.slice(0, i), ...text.slice(i + name.length)];
  }
  return null;
}

type Named = { name: string; aliases?: string[] };
const namesOf = <T extends Named>(list: T[]) =>
  list
    .flatMap((i) => [i.name, ...(i.aliases ?? [])].map((name) => ({ i, name: words(name) })))
    .sort((a, b) => b.name.length - a.name.length);

/** An invoice item is an ingredient when it is the ingredient's name or alias plus only size, grade or packaging words. */
function matchInvoiceItem<T extends Named>(text: string, ingredients: T[]): T | undefined {
  const t = words(text);
  return namesOf(ingredients).find(({ name }) => leftAround(t, name)?.every(isModifier))?.i;
}

/**
 * A photo item belongs to a line of this Delivery when either name contains the other ("egg tray",
 * "strawberry"). Only this Delivery's lines are candidates, so the looser match is safe.
 */
function matchPhotoItem<T extends Named>(text: string, lines: T[]): T | undefined {
  const t = words(text);
  return namesOf(lines).find(({ name }) => leftAround(t, name) !== null || (t.length > 0 && leftAround(name, t) !== null))?.i;
}

/** How suppliers write the three units the shop counts in. Anything else ("tray", "bag") needs a person. */
const UNIT_SPELLINGS: Record<string, string[]> = {
  kg: ["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"],
  l: ["l", "ltr", "litre", "litres", "liter", "liters"],
  pcs: ["pcs", "pc", "piece", "pieces", "biji", "nos", "unit", "units", "ea"],
};
const sameUnit = (written: string, unit: string) => (UNIT_SPELLINGS[unit] ?? [unit]).includes(norm(written));

/** A worse look wins when several photos show the same item. */
const SEVERITY = { fresh: 0, questionable: 1, spoiled: 2 } as const;

const STAFF_COLUMNS = `l.id, i.name as ingredient, l.invoice_item as "invoiceItem", l.delivered_quantity as "deliveredQuantity",
  l.accepted_quantity as "acceptedQuantity", l.rejected_quantity as "rejectedQuantity", l.expiry_date as "expiryDate",
  l.ai_status as "aiStatus", l.ai_confidence as "aiConfidence", l.ai_defects as "aiDefects", l.status`;

/** More than this in one Delivery line is a typo (and would overflow the database). */
const MAX_DELIVERED = 1_000_000;
/** numeric(12,2) holds less than RM 10 000 000 000; no ingredient costs a million a unit. */
const MAX_PRICE = 1_000_000;

function checkDelivered(quantity: number): void {
  if (!(Number.isFinite(quantity) && quantity > 0 && quantity <= MAX_DELIVERED)) {
    throw new Error(`Delivered quantity must be more than 0 and at most ${MAX_DELIVERED}: ${quantity}`);
  }
}

function realIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

const RANK = { fresh: 0, questionable: 1, spoiled: 2 } as const;

export function receivingOn(session: Session, vision: Vision): Receiving {
  const linesOf = (s: Session, deliveryId: number) =>
    s.query<DeliveryLineView & { ingredientId: number; photoRef: string | null; aliases: string[] }>(
      `select ${STAFF_COLUMNS}, l.ingredient_id as "ingredientId", l.photo_ref as "photoRef", i.aliases
       from delivery_lines l join ingredients i on i.id = l.ingredient_id
       where l.delivery_id = $1 order by l.id`,
      [deliveryId],
    );

  // Once a Delivery is closed its expiry dates are on the stock ledger; changing the line would not move them.
  // A date before the day the goods arrived makes the line a suggested rejection (review round 2, R6).
  async function setExpiry(lineId: number, expiryDate: string): Promise<{ expiredOnArrival: boolean }> {
    // Postgres reads words like "tomorrow" as dates, and refuses 2026-02-30 with its own error.
    if (!realIsoDate(expiryDate)) throw new Error(`"${expiryDate}" is not a date like 2026-12-31`);
    const [row] = await session.query<{ expiredOnArrival: boolean }>(
      // A date before arrival suggests rejecting, and remembers what the line said before; a date typed
      // again correctly gives that back (an OCR year misread, review round 6, N-8).
      `update delivery_lines l
       set expiry_date = $2,
           status_before_expiry = case
             when $2::date < (d.received_at at time zone '${BAKERY_TIME_ZONE}')::date then coalesce(l.status_before_expiry, l.status)
             else null end,
           status = case
             when $2::date < (d.received_at at time zone '${BAKERY_TIME_ZONE}')::date then 'reject_suggested'
             else coalesce(l.status_before_expiry, l.status) end
       from deliveries d
       where l.id = $1 and d.id = l.delivery_id and d.status = 'open'
       returning $2::date < (d.received_at at time zone '${BAKERY_TIME_ZONE}')::date as "expiredOnArrival"`,
      [lineId, expiryDate],
    );
    if (!row) throw new Error(`Delivery line ${lineId} does not exist or its Delivery is already closed`);
    return row;
  }

  return {
    async start({ supplierId, receivedAt, purchaseOrderId = null }) {
      const [row] = await session.query<{ id: number }>(
        `insert into deliveries (supplier_id, received_at, received_by, purchase_order_id) values ($1, $2, $3, $4) returning id`,
        [supplierId, receivedAt, session.actor.name, purchaseOrderId],
      );
      return row!.id;
    },

    async readInvoice(deliveryId, photo) {
      const result = await vision.read("invoice", photo);
      if (!result.ok) return { unmatched: [], skipped: [], checkQuantity: [], unreadable: result.reason };
      return session.transaction(async (tx) => {
        await tx.query(`update deliveries set invoice_photo_ref = $2 where id = $1`, [deliveryId, photo.ref]);
        const ingredients = await tx.query<{ id: number; name: string; unit: string; aliases: string[] }>(
          `select id, name, unit, aliases from ingredients`,
        );
        // A second read of the same invoice refreshes its lines instead of adding them again.
        const existing = await linesOf(tx, deliveryId);
        const outcome: InvoiceOutcome = { unmatched: [], skipped: [], checkQuantity: [] };
        for (const line of result.reading.lines) {
          const ingredient = matchInvoiceItem(line.item, ingredients);
          if (!ingredient) {
            outcome.unmatched.push(line.item);
            continue;
          }
          if (line.quantity != null && line.quantity < 0) {
            outcome.skipped.push({ item: line.item, reason: `negative quantity ${line.quantity} (a refund or discount line?)` });
            continue;
          }
          let quantity = line.quantity;
          let price = line.unitPrice != null && line.unitPrice >= 0 && line.unitPrice <= MAX_PRICE ? line.unitPrice : null;
          // A misread number (a phone number read as a quantity) leaves that one line for Staff to count;
          // it must not overflow the database and lose every other line (review round 7, I-6).
          if (quantity != null && !(quantity > 0 && quantity <= MAX_DELIVERED)) {
            outcome.skipped.push({ item: line.item, reason: `quantity ${quantity} is not believable: count what arrived` });
            quantity = null;
            price = null;
          }
          if (quantity != null && line.unit && !sameUnit(line.unit, ingredient.unit)) {
            // RM 13.50 a tray is not RM 13.50 an egg: neither number is kept for this line (review round 2, R1).
            outcome.checkQuantity.push({
              item: line.item, invoiceQuantity: quantity, invoiceUnit: line.unit, ingredientUnit: ingredient.unit, invoiceUnitPrice: price,
            });
            quantity = null;
            price = null;
          }
          const same = existing.find((l) => l.ingredientId === ingredient.id && l.invoiceItem === line.item);
          if (same?.status === "confirmed") continue;
          if (same) {
            await tx.query(`update delivery_lines set delivered_quantity = $2, unit_price = $3 where id = $1`, [same.id, quantity, price]);
          } else {
            await tx.query(
              `insert into delivery_lines (delivery_id, ingredient_id, invoice_item, delivered_quantity, unit_price)
               values ($1, $2, $3, $4, $5)`,
              [deliveryId, ingredient.id, line.item, quantity, price],
            );
          }
        }
        return outcome;
      });
    },

    async addLine(deliveryId, { ingredientId, deliveredQuantity }) {
      if (deliveredQuantity != null) checkDelivered(deliveredQuantity);
      const [row] = await session.query<{ id: number }>(
        `insert into delivery_lines (delivery_id, ingredient_id, delivered_quantity) values ($1, $2, $3) returning id`,
        [deliveryId, ingredientId, deliveredQuantity],
      );
      return row!.id;
    },

    async readExpiry(lineId, photo) {
      const result = await vision.read("expiry", photo);
      if (!result.ok || !result.reading.legible || !result.reading.expiryDate) {
        return { legible: false, expiryDate: null, expiredOnArrival: false };
      }
      const { expiredOnArrival } = await setExpiry(lineId, result.reading.expiryDate);
      return { legible: true, expiryDate: result.reading.expiryDate, expiredOnArrival };
    },

    setExpiry,

    async inspectGoods(deliveryId, photo) {
      // One photo speaks only for what it shows: lines it does not show keep the verdict and the
      // evidence photo an earlier photo gave them, and a worse look always wins.
      const expect = [...new Set((await linesOf(session, deliveryId)).map((l) => l.ingredient))];
      const result = await vision.read("condition", photo, { expect });
      return session.transaction(async (tx) => {
        const lines = await linesOf(tx, deliveryId);
        const ingredients = [...new Map(lines.map((l) => [l.ingredientId, { id: l.ingredientId, name: l.ingredient, aliases: l.aliases }])).values()];
        type Seen = { status: "fresh" | "questionable" | "spoiled"; defects: string[]; evidence: string; countDefective: number | null; label?: "wrong" | "unreadable"; labelText?: string | null };
        const seen = new Map<number, Seen>();
        const unmatchedItems: string[] = [];
        for (const item of result.ok ? result.reading.items : []) {
          // An item the model lists but counts 0 of was not in the photo (it echoes the Delivery's list): skip it.
          if (item.countVisible === 0) continue;
          // "Right product?": a package whose label names another brand or size of a line's product stands for
          // that line, as the wrong product. Only replies that read labels (labelText present) are checked.
          let ingredient = matchPhotoItem(item.name, ingredients);
          if (!ingredient && item.labelText) ingredient = closestLine(item.labelText, ingredients);
          if (!ingredient) {
            unmatchedItems.push(item.labelText || item.name);
            continue;
          }
          const verdict = item.labelText === undefined ? "match" : labelCheck(ingredient.name, item.labelText);
          if (verdict === "other") {
            unmatchedItems.push(item.labelText || item.name);
            continue;
          }
          const sighting: Seen = verdict === "match" ? item : { ...item, label: verdict, labelText: item.labelText };
          const earlier = seen.get(ingredient.id);
          // A wrong product outranks any look; then the worse look wins.
          const rank = (s: Seen) => (s.label === "wrong" ? 3 : SEVERITY[s.status]);
          if (!earlier || rank(sighting) > rank(earlier)) seen.set(ingredient.id, sighting);
        }

        const worstSeen = result.ok
          ? result.reading.items.map((i) => i.status).sort((x, y) => RANK[y] - RANK[x])[0]
          : undefined;
        for (const line of lines) {
          if (line.status === "confirmed") continue;
          const item = seen.get(line.ingredientId);
          if (!item || !result.ok) {
            // An item the photo showed that no line matched may be this line: keep the photo as evidence.
            const keepPhoto = unmatchedItems.length > 0 && line.photoRef === null;
            if (line.status === "pending" || keepPhoto) {
              await tx.query(
                `update delivery_lines set status = case when status = 'pending' then 'needs_inspection' else status end,
                        photo_ref = coalesce(photo_ref, $2) where id = $1`,
                [line.id, keepPhoto ? photo.ref : null],
              );
            }
            continue;
          }
          if (item.label === "wrong") {
            // The wrong product goes back whatever its look: a person confirms the return.
            await tx.query(
              `update delivery_lines set status = 'reject_suggested', ai_status = $2, ai_confidence = $3, ai_defects = $4, photo_ref = $5 where id = $1`,
              [line.id, item.status, result.reading.confidence, `Wrong product: the label reads "${item.labelText}"`, photo.ref],
            );
            continue;
          }
          if (line.aiStatus && SEVERITY[line.aiStatus] > SEVERITY[item.status]) continue;
          if (item.label === "unreadable") {
            await tx.query(
              `update delivery_lines set status = case when status_before_expiry is not null then status else 'needs_inspection' end,
                      ai_status = $2, ai_confidence = $3, ai_defects = $4, photo_ref = $5 where id = $1`,
              [line.id, item.status, result.reading.confidence, "Label not readable: check it is the product ordered", photo.ref],
            );
            continue;
          }
          const suggestion = suggestVerdict({
            status: item.status,
            confidence: result.reading.confidence,
            hiddenOrUnclear: result.reading.hiddenOrUnclear,
            countDefective: item.countDefective,
            // Only an overall verdict no item in the photo explains is a contradiction (round 7, I-5).
            overall: worstSeen === undefined || RANK[result.reading.overall] > RANK[worstSeen] ? result.reading.overall : undefined,
          });
          const defects = [item.defects.join(", "), item.evidence].filter(Boolean).join(": ");
          // Goods that arrived expired stay a suggested rejection, whatever the photo shows; the
          // photo's verdict is kept for when the date is typed again correctly (review round 7, N-1).
          await tx.query(
            `update delivery_lines l
             set status = case when l.status_before_expiry is not null then l.status else $2 end,
                 status_before_expiry = case when l.status_before_expiry is not null then $2 else null end,
                 ai_status = $3, ai_confidence = $4, ai_defects = $5, photo_ref = $6
             where l.id = $1`,
            [line.id, suggestion, item.status, result.reading.confidence, defects, photo.ref],
          );
        }
        return { unmatchedItems };
      });
    },

    async clearInspection(deliveryId) {
      await session.query(
        `update delivery_lines
         set status = case when status_before_expiry is not null then status else 'pending' end,
             status_before_expiry = case when status_before_expiry is not null then 'pending' else null end,
             ai_status = null, ai_confidence = null, ai_defects = null, photo_ref = null
         where delivery_id = $1 and status <> 'confirmed'`,
        [deliveryId],
      );
    },

    async confirmLine(lineId, { rejectedQuantity, deliveredQuantity }) {
      await session.transaction(async (tx) => {
        const [line] = await tx.query<{ delivered: number | null; open: boolean; ingredient: string; unit: string }>(
          `select l.delivered_quantity as delivered, d.status = 'open' as open, i.name as ingredient, i.unit
           from delivery_lines l join deliveries d on d.id = l.delivery_id join ingredients i on i.id = l.ingredient_id
           where l.id = $1`,
          [lineId],
        );
        if (!line) throw new Error(`Delivery line ${lineId} does not exist`);
        if (!line.open) throw new Error(`This Delivery is already closed`);
        if (deliveredQuantity != null) checkDelivered(deliveredQuantity);
        // The ledger keeps grams: 4 decimals would break delivered = accepted + rejected (review round 5, N-1).
        const delivered = round3(deliveredQuantity ?? line.delivered ?? Number.NaN);
        if (Number.isNaN(delivered)) throw new Error(`Enter the delivered quantity first: the invoice did not show it`);
        rejectedQuantity = round3(rejectedQuantity);
        if (!(rejectedQuantity >= 0 && rejectedQuantity <= delivered)) {
          throw new Error(`Rejected Quantity must be between 0 and ${delivered}`);
        }
        // Half an egg is a typo, not a rejection (review round 3, N1). Recipes may still use 0.2 of one.
        if (line.unit === "pcs" && !(Number.isInteger(Number(delivered)) && Number.isInteger(rejectedQuantity))) {
          throw new Error(`${line.ingredient} are counted in whole pcs: enter whole numbers`);
        }
        await tx.query(
          `update delivery_lines set delivered_quantity = $2, rejected_quantity = $3, accepted_quantity = $2::numeric - $3::numeric,
                  status = 'confirmed', confirmed_by = $4 where id = $1`,
          [lineId, delivered, rejectedQuantity, tx.actor.name],
        );
      });
    },

    async removeLine(lineId) {
      // Staff cannot delete rows; the function allows only an unconfirmed line of an open Delivery.
      await session.query(`select remove_delivery_line($1)`, [lineId]);
    },

    async close(deliveryId) {
      // Stock and Return drafts are written by the database function, never by Staff directly (migration 0005).
      await session.query(`select close_delivery($1)`, [deliveryId]);
    },

    async get(deliveryId): Promise<DeliveryView> {
      const [delivery] = await session.query<Omit<DeliveryView, "lines">>(
        `select d.id, s.name as supplier, d.received_at as "receivedAt", d.status
         from deliveries d join suppliers s on s.id = d.supplier_id where d.id = $1`,
        [deliveryId],
      );
      if (!delivery) throw new Error(`Delivery ${deliveryId} does not exist`);
      // Postgres refuses unit_price to Staff (column grants); the Owner's query is the only one naming it.
      const price = session.actor.role === "owner" ? `, l.unit_price as "unitPrice"` : "";
      const lines = await session.query<DeliveryLineView>(
        `select ${STAFF_COLUMNS}${price} from delivery_lines l join ingredients i on i.id = l.ingredient_id
         where l.delivery_id = $1 order by l.id`,
        [deliveryId],
      );
      return { ...delivery, lines };
    },
  };
}
