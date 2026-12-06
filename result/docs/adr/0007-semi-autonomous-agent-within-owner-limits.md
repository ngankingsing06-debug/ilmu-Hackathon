# The AI agent negotiates and orders by itself, within limits the Owner sets (amends ADR-0003)

Status: accepted 2026-12-01 (grilling-log Q34). Amends ADR-0003: the agent no longer only prepares messages.

The Owner sets the limits once: the highest price per unit for each ingredient, the most one order may cost, and which Suppliers the agent may negotiate with (never a Contract Supplier, as before). Within those limits the agent sends order and price messages from the bakery's WhatsApp Business number, reads the Suppliers' replies, answers and counter-offers, and places the order when the price is within the limit. Anything outside a limit (a price above the ceiling, an order above the cap, a reply it cannot understand, a new Supplier) stops and asks the Owner. Every message in and out is kept and shown to the Owner, and the Owner can stop the agent at any time.

The numbers and the decisions are made in code, not by the language model: the model reads a reply ("can do RM 17 if you take 10 kg") into structured terms and writes the next message, and code decides whether the terms are inside the limits. Payment and transport after the Owner's approval are decided in ADR-0008.

## Why

The user wants the agent to get the best price without the Owner typing every message. Limits set by the Owner keep the risk ADR-0003 worried about (an AI harming a supplier relationship, or committing money the Owner did not mean to spend) bounded, while the demo shows a real negotiation.

## Consequences

- Needs a WhatsApp Business (Cloud API) account from Meta and a webhook at a public HTTPS URL to receive replies, so it depends on deployment (ADR-0004). Research (`research/2026-12-01-whatsapp-cloud-api.md`): the demo can run entirely on Meta's free test number (up to 5 verified recipients, the team's phones playing Suppliers), with no business verification, payment method or template review. The Supplier writes first to open the 24-hour window, inside which the agent writes freely; outside it only approved templates may be sent. One message per recipient every 6 seconds; replies must be stored by the app (deduplicated by message id), and a person must be reachable from the conversation. A real number costs per delivered message (Malaysia: Utility RM 0.0564, Marketing RM 0.3467 from 2026-10-01).
- Payment, KYC and logistics stay out of scope (Terms 16.2 still applies to payment details).
- ADR-0003's "every message passes through the Owner's phone" no longer holds; the Owner's control moves to the limits, the log, and a stop switch.

Amended 2026-12-04 by ADR-0010 (proposed): in the real shop every Supplier starts at draft only and earns sending rights per Supplier.

2026-12-04: amended by ADR-0012 (grilling-log Q48–Q51): in the real shop the agent negotiates and sends within the Owner's limits on Telegram from the start; the Owner's Yes is required before any order.
