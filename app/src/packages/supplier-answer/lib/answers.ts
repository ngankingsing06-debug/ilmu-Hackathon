import { agentEventsFor } from "../../agent-events/index.js";
import type { Session } from "../../db/index.js";
import type { SupplierChat } from "../../supplier-chat/index.js";
import { handoffReply, refuse } from "./check.js";
import { supplierFacts } from "./facts.js";
import type { AnswerModel, Answered, SupplierAnswers } from "./types.js";

export interface Options {
  chat: SupplierChat;
  model: AnswerModel;
  /** The store's clock: a time with its zone. */
  now: () => string;
  /** The shop's day (YYYY-MM-DD). */
  today: () => string;
  shop: string;
}

/** The most of their unanswered messages read for one answer, and of the chat before them given as context. */
const MAX_FRESH = 5;
const MAX_EARLIER = 6;
const MAX_MESSAGE = 2_000;

export function answersOn(session: Session, { chat, model, now, today, shop }: Options): SupplierAnswers {
  const tellOwner = (supplierId: number, reason: string) =>
    agentEventsFor(session).record({ kind: "held", by: "agent", at: now(), reason: reason.slice(0, 500), subject: { supplierId } });

  return {
    async answer(supplierId): Promise<Answered> {
      const [bound] = await session.query<{ name: string; answered_through: string }>(
        `select s.name, c.answered_through from supplier_chats c join suppliers s on s.id = c.supplier_id where c.supplier_id = $1`,
        [supplierId],
      );
      if (!bound) return { outcome: "nothing", why: "not_connected" };
      const fresh = await session.query<{ id: string; body: string | null; at: string | Date }>(
        `select id, body, at from supplier_messages where supplier_id = $1 and direction = 'in' and id > $2 order by id`,
        [supplierId, bound.answered_through],
      );
      if (!fresh.length) return { outcome: "nothing", why: "no_new_message" };
      const last = fresh.at(-1)!;
      // Claimed before anything is written: a message is answered once, even when two webhooks arrive together.
      const claimed = await session.query(
        `update supplier_chats set answered_through = $3 where supplier_id = $1 and answered_through = $2 returning supplier_id`,
        [supplierId, bound.answered_through, last.id],
      );
      if (!claimed.length) return { outcome: "nothing", why: "no_new_message" };

      // The shop already wrote after their message (the loop's counter-offer, the Owner's own words): no second message.
      const [after] = await session.query(
        `select 1 from supplier_messages where supplier_id = $1 and direction = 'out' and id > $2
         union all
         select 1 from paused_messages where supplier_id = $1 and released_at is null and at >= $3 limit 1`,
        [supplierId, last.id, last.at],
      );
      if (after) return { outcome: "nothing", why: "we_wrote_last" };

      const message = fresh.slice(-MAX_FRESH).map((m) => m.body?.trim() ?? "").filter(Boolean).join("\n").slice(0, MAX_MESSAGE);
      // A photo or a file with no words: the Owner opens it (the negotiation loop says so on an open request).
      if (!message) return { outcome: "nothing", why: "no_text" };

      const earlier = (await session.query<{ direction: "in" | "out"; body: string | null }>(
        `select direction, body from supplier_messages where supplier_id = $1 and id < $2 and body is not null and status <> 'failed' order by id desc limit $3`,
        [supplierId, fresh[Math.max(0, fresh.length - MAX_FRESH)]!.id, MAX_EARLIER],
      )).reverse().map((m) => ({ from: m.direction === "in" ? "supplier" as const : "shop" as const, text: (m.body ?? "").slice(0, 600) }));

      const facts = await supplierFacts(session, supplierId, { today: today(), shop, message });
      const written = await model.write({ message, facts, supplier: bound.name, shop, earlier });
      if (!written.ok) {
        const reason = `Stockvia could not answer ${bound.name}'s message (${written.reason}): read their message and reply`;
        await tellOwner(supplierId, reason);
        return { outcome: "handed", reason };
      }
      const refused = written.reply === null ? null : refuse(written.reply, { facts });
      const handoff = written.handoff || refused !== null;
      // A hand-off's words are code's, in their language: whatever the model wrote beside it is not sent.
      const text = handoff ? handoffReply(message) : written.reply;
      if (handoff) {
        await tellOwner(supplierId, refused
          ? `${bound.name} wrote and Stockvia's answer was not sent (${refused}): read their message and reply`
          : `${bound.name} asked something only you can decide or the records do not hold: read their message and reply`);
      }
      if (text === null) return { outcome: "nothing", why: "no_reply_needed" };
      // The agent's message: the stop switch holds it for the Owner's Send like any other (supplier-chat).
      const sent = await chat.send(supplierId, text, "agent");
      return { outcome: "answered", text, handoff, message: sent };
    },
  };
}
