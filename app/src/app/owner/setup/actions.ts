"use server";

import { revalidatePath } from "next/cache";
import { wordsFor } from "../../errors";
import { requireRole } from "../../session";
import { shopSetup } from "../../store";
import type { ChatResult, CheckResult, LinkResult, SheetResult } from "../../../ui/owner/setup-tools";

/** Setup and imports (ticket real-shop/09). Every action is the Owner's. */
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
  return shopSetup();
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
    if (!file) return { error: "Choose the CSV file first." };
    const b = file.bytes;
    if ((b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf) || /\.xlsx?$/i.test(file.name)) {
      return { error: "That is an Excel file. In Excel choose File › Save As › CSV UTF-8 (in Google Sheets: File › Download › CSV), then choose the .csv file here." };
    }
    const csv = text(b);
    const day = String(form.get("day") ?? "");
    const kind = form.get("kind");
    let result: SheetResult;
    if (kind === "suppliers") {
      const r = await s.suppliersSheet(csv);
      result = { done: "Saved: {added} new Suppliers, {updated} updated.", values: r };
    } else if (kind === "items") {
      const r = await s.itemsSheet(csv, day);
      result = { done: "Saved: {linked} items to reorder, {supplierItems} Supplier packs.", values: r };
    } else if (kind === "stock") {
      const r = await s.openingStock(csv, day);
      result = { done: "Saved: the count of {items} items.", values: r };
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
