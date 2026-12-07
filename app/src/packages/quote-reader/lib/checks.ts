import type { QuoteReading } from "../index.js";
import { sstIn } from "./words.js";

/**
 * SST, checked by code on the whole reply (spec holds: "a price that does not say whether it includes SST"):
 * a price read from a reply that says neither "incl. SST" nor "+SST" (in any of the three languages) is held
 * for the Owner to confirm. A reply with no price has nothing to confirm.
 */
export function withSst(reading: QuoteReading, text: string, item: string): QuoteReading {
  const sst = sstIn(text);
  const holds = (reading.holds ?? []).filter((h) => h.kind !== "sst");
  if (sst === "not_stated" && reading.unitPrice !== null) {
    holds.push({
      kind: "sst",
      reason: `${item}: their reply does not say whether RM ${reading.unitPrice.toFixed(2)} includes SST: confirm it`,
      words: reading.evidence.unitPrice ?? "",
    });
  }
  const out: QuoteReading = { ...reading, sst };
  if (holds.length) out.holds = holds;
  else delete out.holds;
  return out;
}
