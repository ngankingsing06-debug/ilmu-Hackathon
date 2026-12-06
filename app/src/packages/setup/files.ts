/**
 * The team's way in for a chat export saved on a machine (spec "Backfill quotes": "the raw files are deleted
 * after import; only prices and source lines are kept"): read the file, keep its prices, then delete it. A
 * file that could not be imported is kept, so it can be fixed and tried again (deleted within 24 hours by
 * hand, spec "Personal data").
 */
import { readFile, rm } from "node:fs/promises";
import { basename } from "node:path";
import type { Session } from "../db/index.js";
import { chatImportsFor } from "./chat.js";

export async function importChatExportFile(session: Session, options: { now: () => string }, input: { path: string; supplierId: number; you?: string }) {
  const bytes = new Uint8Array(await readFile(input.path));
  const done = await chatImportsFor(session, options).commit({ supplierId: input.supplierId, fileName: basename(input.path), bytes, you: input.you });
  await rm(input.path);
  return done;
}
