import type { SentMessage } from "../../supplier-chat/index.js";

/** What the model is asked: the Supplier's words and the facts code retrieved for them. */
export interface Asked {
  /** Their new message(s), oldest first, joined by line breaks. */
  message: string;
  /** What the shop's records say that this Supplier may know (lib/facts.ts). */
  facts: string;
  supplier: string;
  shop: string;
  /** The few messages before theirs, oldest first, for what "it" and "that order" mean. */
  earlier: { from: "supplier" | "shop"; text: string }[];
}

/** `reply` null: no answer is needed. `handoff`: the Owner must read their message (a decision, or not in the facts). */
export type Written = { ok: true; reply: string | null; handoff: boolean } | { ok: false; reason: string };

/** Writes the words of an answer. ILMU in the shop (ilmu.ts); a controlled one in tests. */
export interface AnswerModel {
  write(asked: Asked): Promise<Written>;
}

export type Answered =
  /** A message went out (or waits for the Owner's Send while automatic sending is off). */
  | { outcome: "answered"; text: string; handoff: boolean; message: SentMessage }
  /** Nothing was sent, and nothing is needed from the Owner because of this module. */
  | { outcome: "nothing"; why: "not_connected" | "no_new_message" | "no_text" | "we_wrote_last" | "no_reply_needed" }
  /** No answer could be written: the Owner is told to read the message (logged as held). */
  | { outcome: "handed"; reason: string };

export interface SupplierAnswers {
  /**
   * Answers the Supplier's messages nobody answered yet, at most once each. Call it after the negotiation loop
   * read them: when the loop already wrote back (a counter-offer), nothing more is sent.
   */
  answer(supplierId: number): Promise<Answered>;
}
