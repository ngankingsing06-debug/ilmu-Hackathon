# In the real shop the agent starts at "draft only" and earns sending rights per Supplier (amends ADR-0007)

Status: proposed 2026-12-04 (`stockvia-real-shop-spec.md`), waiting for the user's decision. Until then the spec builds the real shop as draft only, which is also ADR-0007's safe default for a shop without a WhatsApp Business number.

ADR-0007 lets the agent send and negotiate within the Owner's limits from a WhatsApp Business number. For the real shop this week:

- Every Supplier starts at **draft only**. The agent reads, compares and drafts; the Owner sends from their own WhatsApp with one tap, so Suppliers see the Owner's own number.
- A Supplier can be promoted to **send within limits** (ADR-0007) only by the Owner, and only after at least 5 of that Supplier's quotes have been read and confirmed by the Owner without correction. Any correction drops the Supplier back to draft only. The Owner has a stop switch that pauses all sending.
- Promotion needs a WhatsApp Business number (Meta business verification), which the shop does not have this week. So in the real shop the ladder records the track record ("4 of 5 readings confirmed") but stays at draft only. Sending within limits is shown in the demo only, on Meta's test number with team phones playing Suppliers, and is labelled as such.

## Why

A shop owner's first question about an AI agent is whether it will embarrass them with their Suppliers. Trust that is earned per Supplier, visible as a count, and lost on a single mistake answers that. It also keeps the real-use claims honest: nothing is shown as automatic in the real shop that did not happen automatically.

## Consequences

- ADR-0007's limits, logs and stop switch stay. Only the starting point and the promotion rule are new.
- The record of readings and corrections lives in the agent event log, which also feeds the shift report.

2026-12-04: amended by ADR-0012 (grilling-log Q48–Q51): in the real shop the agent negotiates and sends within the Owner's limits on Telegram from the start; the Owner's Yes is required before any order.
