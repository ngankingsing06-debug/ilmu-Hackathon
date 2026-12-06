"use server";

import { revalidatePath } from "next/cache";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { shopSetup } from "../../store";
import type { ChatResult, CheckResult, LinkResult, SheetResult } from "../../../ui/owner/setup-tools";

/** Setup and imports (ticket real-shop/09). Every action is the Owner's and only in the real shop. */
const MAX_FILE = 4_000_000;

const refresh = () => {
  try {
    for (const path of ["/owner", "/owner/setup", "/owner/setup/chat"]) revalidatePath(path);
  } catch {
    // Outside a request (tests) there is no page cache to refresh.
  }
};

async function setup() {
  await requireRole("owner");
  const s = await shopSetup();
  if (!s) throw new Error("Setup and imports are in the real shop.");
  return s;
}

async function fileOf(form: FormData, name = "file"): Promise<{ name: string; bytes: Uint8Array } | null> {
  const file = form.get(name);
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_FILE) throw new Error("That file is over 4 MB. Export fewer days at a time.");
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}
const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");

export async function makeUploadLink(_previous: LinkResult, form: FormData): Promise<LinkResult> {
  try {
    const made = await (await setup()).makeLink(String(form.get("label") ?? ""));
    refresh();
    return { token: made.token };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

export async function revokeUploadLink(id: number): Promise<void> {
  await (await setup()).revokeLink(id);
  refresh();
}

export async function undoImport(id: number): Promise<void> {
  await (await setup()).undoImport(id);
  refresh();
}

export async function checkPosExport(_previous: CheckResult, form: FormData): Promise<CheckResult> {
  try {
    const s = await setup();
    const file = await fileOf(form);
    if (!file) return { error: "Pick the POS export (CSV) first." };
    return { check: await s.check(text(file.bytes)) };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

export async function importSheet(_previous: SheetResult, form: FormData): Promise<SheetResult> {
  try {
    const s = await setup();
    const file = await fileOf(form);
    if (!file) return { error: "Pick the sheet (CSV) first." };
    const csv = text(file.bytes);
    const day = String(form.get("day") ?? "");
    const kind = form.get("kind");
    let result: SheetResult;
    if (kind === "suppliers") {
      const r = await s.suppliersSheet(csv);
      result = { done: "{added} Suppliers added, {updated} updated.", values: r };
    } else if (kind === "items") {
      const r = await s.itemsSheet(csv, day);
      result = { done: "{linked} items now managed for reorder; {supplierItems} Supplier packs saved.", values: r };
    } else if (kind === "stock") {
      const r = await s.openingStock(csv, day);
      result = { done: "Opening count in for {items} items.", values: r };
    } else return { error: "Unknown sheet" };
    refresh();
    return result;
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

export async function importChatExport(_previous: ChatResult, form: FormData): Promise<ChatResult> {
  try {
    const s = await setup();
    const supplierId = Number(form.get("supplier"));
    if (!Number.isSafeInteger(supplierId) || supplierId <= 0) return { error: "Pick a Supplier." };
    const file = await fileOf(form);
    if (!file) return { error: "Pick the chat export first." };
    const you = String(form.get("you") ?? "").trim() || undefined;
    const reading = await s.importChat({ supplierId, fileName: file.name, bytes: file.bytes, you });
    refresh();
    return { reading };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}
