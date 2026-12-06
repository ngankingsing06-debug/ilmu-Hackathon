"use server";

import { revalidatePath } from "next/cache";
import { wordsFor } from "../../../errors";
import { requireRole } from "../../../session";
import { shopSetup } from "../../../store";
import type { ColumnAnswers, OwnerImported, OwnerPosFile, SampleCounts } from "../../../../packages/screens/shop";

/**
 * Connect your shop's data (ticket real-shop/18, pic/stockvia-shop-6-connect-data.png): the Owner's own POS
 * export read, asked about, previewed and imported; the switch from the sample data. Owner only, real shop only.
 * Every call sends the file again: nothing of it is kept between steps.
 */
const MAX_FILE = 4_000_000;

export type SalesRead = { file: OwnerPosFile } | { error: string };
export type SalesImported = { imported: OwnerImported } | { error: string };
export type SwitchResult = { removed: SampleCounts } | { error: string } | null;

const refresh = () => {
  try {
    for (const path of ["/", "/owner", "/owner/setup", "/owner/setup/connect"]) revalidatePath(path, path === "/" ? "layout" : "page");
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

/** The file as text; an Excel file is refused with how to save it as CSV (no Excel reader: no new dependency). */
async function csvOf(form: FormData): Promise<string> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Pick the POS export (CSV) first.");
  if (file.size > MAX_FILE) throw new Error("That file is over 4 MB. Export fewer months at a time.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const oldExcel = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  if (zip || oldExcel || /\.xlsx?$/i.test(file.name)) {
    throw new Error("That is an Excel file. Open it in Excel, choose File › Save As › CSV UTF-8, then pick the .csv file here.");
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");
}

function answersOf(form: FormData): ColumnAnswers {
  const raw = form.get("answers");
  if (typeof raw !== "string" || !raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
  return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "string" && v.length <= 200)) as ColumnAnswers;
}

export async function readSalesFile(form: FormData): Promise<SalesRead> {
  try {
    const s = await setup();
    return { file: await s.readPosFile(await csvOf(form), answersOf(form)) };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

export async function importSalesFile(form: FormData): Promise<SalesImported> {
  try {
    const s = await setup();
    const imported = await s.importPosFile(await csvOf(form), answersOf(form), { switchFromSample: form.get("switch") === "yes" });
    refresh();
    return { imported };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

export async function undoSalesImport(id: number): Promise<{ undone: true } | { error: string }> {
  try {
    await (await setup()).undoImport(id);
    refresh();
    return { undone: true };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}

export async function switchFromSample(_previous: SwitchResult, form: FormData): Promise<SwitchResult> {
  try {
    if (form.get("confirm") !== "yes") return { error: "Tick the box first: the sample data cannot be brought back." };
    const removed = await (await setup()).switchToOwnData();
    refresh();
    return { removed };
  } catch (e) {
    return { error: wordsFor(e) };
  }
}
