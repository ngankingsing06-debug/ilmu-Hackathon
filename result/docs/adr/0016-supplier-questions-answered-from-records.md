# A Supplier's question is answered by ILMU from the shop's records about that Supplier; code retrieves, checks and hands off

Status: built 2026-12-08 on the user's request ("the bot only sends; when a Supplier asks something or sends a quote, the AI does not answer: build a RAG system on our database with ILMU"). Not reviewed by a review subagent (reviews are off since 2026-12-07); checked by tests and by 28 messages tried against the real ILMU API.

## What was wrong

The bot did receive messages (ADR-0012), but a message was only ever read for prices, and only while a quote request to that Supplier was open (`negotiation-loop` `replied`). A question ("where do I deliver?", "how many do you want?", "is PO-0007 paid?") or any message outside a request got no answer.

## Decision

A new package, `app/src/packages/supplier-answer`, runs after the negotiation loop has read a message (`screens/shop.ts`, `telegram.receive`):

1. **Retrieve (code).** `lib/facts.ts` selects what the shop's records say that this Supplier may know: the shop's name, delivery address, phone and opening hours; their part of the newest quote request (items, quantities, the day needed, their own prices, our counter-offer, where it stands); the last 5 orders with them (lines, agreed prices, delivery day, payment); and the catalogue items their message names. Every query is bound to the Supplier's id.
2. **Generate (ILMU).** `ilmu.ts` sends those facts and the message to `ilmu-v3.1` (`ILMU_SUPPLIER_ANSWER_MODEL` picks another) and gets `{reply, handoff}`.
3. **Check (code).** `lib/check.ts` refuses a reply that names an amount of money the facts do not hold, or that uses words of agreement (accept, agree, deal, setuju, 同意, 接受, 成交).
4. **Hand off (code).** When the model says the Owner must decide, or the check refuses, the Supplier gets a fixed sentence written in code, in the language of their message (English, Malay, Chinese), and a `held` event tells the Owner to read the message.

The model decides nothing (ADR-0007 stands): prices are still read and decided by the negotiation loop. When the loop already wrote back (a counter-offer), no second message is sent. An answer is the agent's message, so the stop switch holds it for the Owner's Send like any other (ADR-0014). Without `ILMU_API_KEY`, or with `STOCKVIA_SUPPLIER_ANSWERS=off`, nothing is answered, as before.

## Why retrieval is SQL and not a vector index

"RAG" here is retrieval by structured query plus a keyword match on item names, not embeddings:

- What a Supplier asks about is rows (an order, a request, an address), found exactly by the Supplier's id. A similarity search would add nothing and could return another Supplier's rows.
- The safety rule is "only what this Supplier may know". With SQL that is a property of the queries: the Owner's price limits, hold reasons, other Suppliers' names and prices, stock, sales and draft orders are never selected, so no prompt can leak them. A test asserts the facts hold none of them.
- No embedding endpoint of ILMU has been verified, and a vector column would need pgvector on both PGlite and Supabase.

If the shop later has documents (a Supplier's price list as PDF, terms, delivery notes), a vector index over those is the next step; the seam (`AnswerModel`, `supplierFacts`) does not change.

## Where each guardrail sits (agent-environment-design's inverted pyramid)

| Risk | Layer | How |
|---|---|---|
| Leaking limits, other Suppliers, stock | Code (A) | Never selected by `lib/facts.ts`; test |
| The model commits the shop | Code (A) | An answer has no effect on a request or an order: the module only sends text |
| An invented price in the text | Check (B) | `refuse()`; test |
| Words of agreement | Check (B) | `refuse()`; test. A word list, so a backstop only |
| Wrong language on a hand-off | Code (A) | The sentence is code's, picked from the message's script and words |
| The model working out weekdays wrongly (seen live: it refused a Friday delivery on a false reason) | Code (A) + prose | Every date in the facts carries its weekday; a change of day is a hand-off |
| Answering twice | Code (A) | `supplier_chats.answered_through` claimed before writing (migration 0054) |
| Tone, when no reply is needed | Prose | The system prompt |

## Known limits

- A quote sent with no request open is acknowledged and handed to the Owner; it is not saved as a quote.
- A photo or file with no words is not answered.
- The agreement check is a word list: a model that agrees in other words is stopped only by the prompt. The cost of that failure is words, never an order.
- Suppliers reached by a pasted WhatsApp reply get no answer (there is no chat to answer in).

## Also on 2026-12-08: the Suppliers sheet takes a Telegram username

The setup sheet had only `whatsapp`. It now takes an optional `telegram` column (`@name` or `t.me/name`, kept without `@`; `suppliers.telegram`, migration 0055). It records where the Owner finds the Supplier to share the one-time link. A bot cannot write to a username, so the chat is still bound by the Supplier's tap. `whatsapp` stays required: it is also the phone number transport uses.
