"use server";

import { revalidatePath } from "next/cache";
import type { ReceiveOp, ReceiveResult } from "../../../ui/receive/types";
import { appStore } from "../../store";
import { asResult, currentStaffName, requireRole } from "../../session";

const str = (v: unknown) => (typeof v === "string" ? v : "");
/** Only a camera photo carries a picture; screens checks its kind and size. */
const pic = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : Number.NaN);

/** Every receiving step goes through here: the op is checked field by field, then run by `screens`. */
export async function receiveAct(key: string, op: ReceiveOp): Promise<ReceiveResult> {
  await requireRole("staff");
  const r = (await appStore()).staff(await currentStaffName()).receiving;
  const k = str(key);
  const result = await asResult(async () => {
    switch (op?.kind) {
      case "open":
        return { delivery: await r.open(k) };
      case "readInvoice":
        return { delivery: await r.readInvoice(k, str(op.photoRef), pic(op.dataUri)) };
      case "skipInvoice":
        return { delivery: await r.skipInvoice(k) };
      case "chooseArrived":
        return { delivery: await r.chooseArrived(k, num(op.lineId), num(op.arrived)) };
      case "removeLine":
        return { delivery: await r.removeLine(k, num(op.lineId)) };
      case "addItem":
        return { delivery: await r.addItem(k, { ingredient: str(op.ingredient), quantity: num(op.quantity) }) };
      case "photographGoods":
        return { delivery: await r.photographGoods(k, str(op.photoRef), pic(op.dataUri)) };
      case "removeGoodsPhoto":
        return { delivery: await r.removeGoodsPhoto(k, str(op.photoRef)) };
      case "decide":
        return { delivery: await r.decide(k, num(op.lineId), num(op.rejected)) };
      case "readLabel": {
        const { legible, delivery } = await r.readLabel(k, num(op.lineId), str(op.photoRef), pic(op.dataUri));
        return { delivery, legible };
      }
      case "setExpiry":
        return { delivery: await r.setExpiry(k, num(op.lineId), str(op.date)) };
      case "close":
        return { delivery: await r.close(k, typeof op.returnMethods === "object" && op.returnMethods ? op.returnMethods : {}) };
      default:
        throw new Error("Unknown step");
    }
  });
  if (op?.kind === "close" || op?.kind === "readInvoice" || op?.kind === "skipInvoice") revalidatePath("/staff", "layout");
  return result.ok ? { ok: true, ...result.value } : { ok: false, error: result.error };
}
