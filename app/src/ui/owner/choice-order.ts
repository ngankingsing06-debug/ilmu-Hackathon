import type { Choice } from "./types";

/**
 * Which of the Owner's two buttons comes first after "Decide myself" or a hand-over (review r4, B2):
 * the backend's `choice` decides, so the negotiation page and Needs you never disagree. Agreeing comes
 * first when the reply is not dearer than the fallback, or when there is no fallback to order.
 */
export function choiceOrder(input: { choice: Choice | null; hasFallback: boolean; canAgree: boolean }): ("agree" | "fallback")[] {
  const both: ("agree" | "fallback")[] = !input.hasFallback || input.choice?.primary === "agree" ? ["agree", "fallback"] : ["fallback", "agree"];
  return both.filter((b) => (b === "agree" ? input.canAgree : input.hasFallback));
}
