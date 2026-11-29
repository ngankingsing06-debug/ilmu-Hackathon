"use server";

import { revalidatePath } from "next/cache";
import { RETURN_OUTCOMES, SUPPLIER_REPLIES, type OwnerBuy, type OwnerMessages, type OwnerPlan, type OwnerPosFormat, type OwnerPosImport, type OwnerTracking } from "../../packages/screens/index";
import { demoStore } from "../demo-store";
import { asResult, requireRole } from "../session";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** Every Owner action: Owner only, errors back as words, the Owner's pages refreshed. */
async function run<T>(work: (owner: Awaited<ReturnType<typeof ownerScreens>>) => Promise<T>): Promise<Result<T>> {
  await requireRole("owner");
  const result = await asResult(async () => work(await ownerScreens()));
  revalidatePath("/owner", "layout");
  return result;
}
const ownerScreens = async () => (await demoStore()).owner();

const bad = (error: string) => ({ ok: false as const, error });
const isText = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** `format`: the Owner's column picks for this shop's POS (checked again field by field in screens). */
export async function importPos(csv: unknown, format?: unknown): Promise<Result<OwnerPosImport>> {
  if (!isText(csv)) return bad("Choose the CSV file the POS exported");
  if (format !== undefined && (typeof format !== "object" || format === null)) return bad("Could not read those columns");
  return run((o) => (format === undefined ? o.importPos(csv) : o.importPos(csv, format as OwnerPosFormat)));
}

export async function importSamplePos(): Promise<Result<OwnerPosImport>> {
  return run((o) => o.importSamplePos());
}

export async function setPlanned(product: unknown, planned: unknown): Promise<Result<OwnerPlan>> {
  if (!isText(product) || !isNumber(planned)) return bad("Could not read that number");
  return run((o) => o.setPlanned(product, planned));
}

export async function setBuyQuantity(lineId: unknown, quantity: unknown): Promise<Result<OwnerBuy>> {
  if (!isNumber(lineId) || !isNumber(quantity)) return bad("Could not read that number");
  return run((o) => o.setBuyQuantity(lineId, quantity));
}

export async function editMessage(id: unknown, text: unknown): Promise<Result<OwnerMessages>> {
  if (!isText(id) || !isText(text)) return bad("Could not read that message");
  return run((o) => o.editMessage(id, text));
}

export async function switchMessage(id: unknown, on: unknown): Promise<Result<OwnerMessages>> {
  if (!isText(id) || typeof on !== "boolean") return bad("Could not read that switch");
  return run((o) => o.switchMessage(id, on));
}

export async function markSent(id: unknown): Promise<Result<void>> {
  if (!isText(id)) return bad("Could not read that message");
  return run((o) => o.markSent(id));
}

export async function skipMessage(id: unknown): Promise<Result<void>> {
  if (!isText(id)) return bad("Could not read that message");
  return run((o) => o.skipMessage(id));
}

export async function recordReply(orderId: unknown, reply: unknown): Promise<Result<OwnerTracking>> {
  const known = SUPPLIER_REPLIES.find((r) => r === reply);
  if (!isNumber(orderId) || !known) return bad("Pick what the Supplier said");
  return run((o) => o.recordReply(orderId, known));
}

export async function markPaid(orderId: unknown): Promise<Result<OwnerTracking>> {
  if (!isNumber(orderId)) return bad("Unknown order");
  return run((o) => o.markPaid(orderId));
}

export async function returnOutcome(returnId: unknown, outcome: unknown): Promise<Result<OwnerTracking>> {
  const known = RETURN_OUTCOMES.find((r) => r === outcome);
  if (!isNumber(returnId) || !known) return bad("Pick what the Supplier did");
  return run((o) => o.returnOutcome(returnId, known));
}

/**
 * Demo only (review r4 I-D): a judge who opens the Owner first has an empty morning, so the
 * receiving → return → buying loop is invisible. This plays the staff's morning for them through
 * the same Staff screens a person would use: the Bake Plan as planned, eggs with 6 cracked
 * rejected (claim later), cream with the invoice's 6 l and its label read. A step already done
 * (the judge did part of it as staff) is skipped.
 */
export async function playMorning(): Promise<Result<null>> {
  await requireRole("owner");
  const result = await asResult(async () => {
    const staff = (await demoStore()).staff("Aina");
    const r = staff.receiving;
    const step = async (work: () => Promise<unknown>) => {
      try {
        await work();
      } catch {
        // already done, or not possible from here: leave it as it is
      }
    };
    await step(() => staff.confirmBakePlan({}));
    const states = Object.fromEntries((await r.today()).map((d) => [d.key, d.state]));

    if (states["ladang-telur"] !== "done") {
      await step(() => r.readInvoice("ladang-telur", "eggs-invoice.jpg"));
      await step(() => r.photographGoods("ladang-telur", "eggs-goods.jpg"));
      for (const l of (await r.open("ladang-telur")).lines) {
        if (!l.decided) await step(() => r.decide("ladang-telur", l.id, l.ai?.defective ?? 0));
      }
      const eggs = await r.open("ladang-telur");
      const methods = Object.fromEntries(eggs.lines.filter((l) => (l.decided?.rejected ?? 0) > 0).map((l) => [l.id, "later" as const]));
      await step(() => r.close("ladang-telur", methods));
    }

    if (states["dairy-segar"] !== "done") {
      await step(() => r.readInvoice("dairy-segar", "cream-invoice.jpg"));
      for (const l of (await r.open("dairy-segar")).lines) {
        if (l.arrived === null && l.choices.length) await step(() => r.chooseArrived("dairy-segar", l.id, l.invoiceQuantity ?? l.choices[0]!));
      }
      await step(() => r.photographGoods("dairy-segar", "cream-goods.jpg"));
      for (const l of (await r.open("dairy-segar")).lines) {
        if (!l.decided) await step(() => r.decide("dairy-segar", l.id, l.ai?.defective ?? 0));
        if (l.expiryDate === null) await step(() => r.readLabel("dairy-segar", l.id, "cream-label.jpg"));
      }
      await step(() => r.close("dairy-segar", {}));
    }
    return null;
  });
  revalidatePath("/", "layout");
  return result;
}
