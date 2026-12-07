"use server";

import { revalidatePath } from "next/cache";
import { wordsFor } from "../../../../errors";
import { requireRole } from "../../../../session";
import { shopPos } from "../../../../store";

/**
 * The Owner's POS connection (design 36–43, desktop 8b): the same calls from the phone and the computer.
 * Owner only, real shop only. The key is sent once per call and never sent back.
 */
type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

const refresh = () => {
  try {
    for (const path of ["/owner", "/owner/setup/connect", "/owner/setup/connect/pos", "/owner/workspace"]) revalidatePath(path, "page");
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

async function pos() {
  await requireRole("owner");
  const p = await shopPos();
  if (!p) throw new Error("Connecting a POS is in the real shop. The demo has its sample sales.");
  return p;
}

async function run<T>(work: () => Promise<T>): Promise<Answer<T>> {
  try {
    const value = await work();
    refresh();
    return { ok: true, value };
  } catch (e) {
    return { ok: false, error: wordsFor(e) };
  }
}

const keyOf = (form: FormData) => {
  const key = form.get("key");
  return typeof key === "string" ? key : "";
};

export async function connectPosKey(form: FormData) {
  const store = form.get("store");
  return run(async () => (await pos()).connect({ key: keyOf(form), ...(typeof store === "string" && store ? { storeId: store } : {}) }));
}
export async function importPosFirst(form: FormData) {
  return run(async () => {
    const done = await (await pos()).importFirst({ switchFromSample: form.get("switch") === "yes" });
    return { receipts: done.receipts, lines: done.lines, refunds: done.refunds, newProducts: done.newProducts.length, skipped: done.skipped.length };
  });
}
export async function checkPosNow() {
  return run(async () => (await pos()).sync());
}
export async function replacePosKey(form: FormData) {
  return run(async () => (await pos()).replaceKey(keyOf(form)));
}
export async function undoPosImport() {
  return run(async () => (await pos()).undo());
}
export async function disconnectPos() {
  return run(async () => (await pos()).disconnect());
}
