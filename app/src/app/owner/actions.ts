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
  const at = new Date().toISOString();
  return run((o) => o.importPos(csv, format as OwnerPosFormat | undefined, at));
}

export async function importSamplePos(): Promise<Result<OwnerPosImport>> {
  const at = new Date().toISOString();
  return run((o) => o.importSamplePos(at));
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

export async function setMonthlyTerms(orderId: unknown, dueOn: unknown): Promise<Result<OwnerTracking>> {
  return run((o) => {
    if (!isNumber(orderId) || !isText(dueOn)) throw new Error("Enter a real date");
    return o.setMonthlyTerms(orderId, dueOn);
  });
}

export async function returnOutcome(returnId: unknown, outcome: unknown): Promise<Result<OwnerTracking>> {
  const known = RETURN_OUTCOMES.find((r) => r === outcome);
  if (!isNumber(returnId) || !known) return bad("Pick what the Supplier did");
  return run((o) => o.returnOutcome(returnId, known));
}

/**
 * Demo only (review r4 I-D): a judge who opens the Owner first has an empty morning, so the
 * receiving → return → buying loop is invisible. This plays the staff's morning for them through
 * the same Staff screens a person would use for shelf counts and manual receiving. A step already done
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

    for (const key of ["tepung-maju", "dairy-segar"]) {
      if (states[key] === "done") continue;
      await step(() => r.skipInvoice(key));
      const delivery = await r.open(key);
      for (const line of delivery.lines) {
        if (line.arrived === null && line.ordered !== null) await r.chooseArrived(key, line.id, line.ordered);
        if (!line.decided) await r.decide(key, line.id, key === "tepung-maju" ? 2 : 0);
        if (line.expiryDate === null) await r.setExpiry(key, line.id, key === "tepung-maju" ? "2027-04-30" : "2026-12-06");
      }
      const checked = await r.open(key);
      const methods = Object.fromEntries(checked.lines.filter((line) => (line.decided?.rejected ?? 0) > 0).map((line) => [line.id, "later" as const]));
      await r.close(key, methods);
    }
    return null;
  });
  revalidatePath("/", "layout");
  return result;
}
