/**
 * Inspection rules: what the system suggests for a Delivery line from what the AI saw.
 * The suggestion is never final; Staff confirm every line. The rules lean cautious because
 * the worst error is calling a bad item good (proposal §6.4).
 */
export type Suggestion = "accept_suggested" | "needs_inspection" | "reject_suggested";

/** Starting value, to be tuned from the cv-eval run. */
export const MIN_CONFIDENCE = 0.7;

export interface Sighting {
  status: "fresh" | "questionable" | "spoiled";
  confidence: number;
  /** What the AI said it could not see. Non-empty means a person must look. */
  hiddenOrUnclear: string;
  /** Items the AI counted as defective. Above 0 contradicts "fresh": a person must look. */
  countDefective?: number | null;
  /** The AI's verdict on the whole photo. Worse than the item's contradicts it: a person must look. */
  overall?: "fresh" | "questionable" | "spoiled";
}

const RANK = { fresh: 0, questionable: 1, spoiled: 2 } as const;

export function suggestVerdict(sighting: Sighting | null): Suggestion {
  if (!sighting) return "needs_inspection";
  if (sighting.status === "spoiled") return "reject_suggested";
  if (sighting.status === "questionable") return "needs_inspection";
  if (sighting.confidence < MIN_CONFIDENCE) return "needs_inspection";
  if (sighting.hiddenOrUnclear.trim() !== "") return "needs_inspection";
  if ((sighting.countDefective ?? 0) > 0) return "needs_inspection";
  if (sighting.overall && RANK[sighting.overall] > RANK[sighting.status]) return "needs_inspection";
  return "accept_suggested";
}
