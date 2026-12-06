# Every outside service sits behind a port with a stand-in, so the real shop runs before its accounts exist; Suppliers are reached on Telegram first

Status: accepted 2026-12-04 by the user (grilling-log Q48–Q51). Amends ADR-0010 (the real shop no longer starts at draft only) and ADR-0007 (the agent sends within the Owner's limits from the real shop's own channel).

Stockvia talks to seven outside services that each need an account the shop must register for: Telegram (a bot token), Lalamove (transport), Billplz Payment Order (paying Suppliers), HitPay (customers paying), EasyParcel (courier quotes), a geocoder, and ILMU (reading). Each one is reached only through a **port**: a small TypeScript interface in the package that needs it, with one real adapter and one **stand-in** adapter.

- The real adapter is chosen when its keys are set in the environment; otherwise the stand-in is used. Which one is live is shown to the Owner in Manage → Connections ("Telegram: connected" / "Billplz: not connected yet, payments are one tap in your bank app"), never hidden.
- A stand-in is not a fake that pretends: it does the honest manual version of the step. Transport without Lalamove keys shows the Owner "Book a Lalamove in your app: pickup X, drop Y" and records it when done; payment without Billplz shows the amount and "Paid" after the Owner pays in the bank app; messaging without a Telegram token shows the prepared message with a wa.me link (today's behaviour).
- Tests use in-memory adapters that record calls, at the same port.

**Suppliers are reached on Telegram first** (Q49). A shop bot cannot start a chat, so each Supplier taps the shop's bot link once (`t.me/<bot>?start=<supplier code>`), which binds their chat to the Supplier record. After that the agent sends requests for quotes, reads replies, counters within the Owner's limits (the existing `negotiation` package decides; the model only reads and writes), reports the best offer, and after the Owner taps Yes sends the order. Every message in and out is stored. A Supplier who will not use Telegram stays on the prepared-message path. WhatsApp Cloud API (a new number) can replace Telegram later behind the same port.

The full loop runs in the real shop, not as a demo (Q48): negotiate → Owner's Yes → order → transport if the Supplier does not deliver → goods signed for → payment (automatic through Billplz once the shop's account is approved; one tap in the bank app until then).

## Consequences

- The Owner's stop switch pauses every automatic send on every port.
- Webhook routes (Telegram, HitPay, Lalamove, Billplz) each verify their own secret or signature and are idempotent.
- Supplier bank details are needed only for Billplz payouts; they are stored encrypted, Owner-only, and only once the Owner turns payouts on.
