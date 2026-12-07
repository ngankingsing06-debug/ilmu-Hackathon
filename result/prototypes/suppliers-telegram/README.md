# Suppliers on Telegram only (design, 2026-12-07)

The user decided on 2026-12-07 that the shop's suppliers move to Telegram and WhatsApp is dropped ("订货的货源都变成 telegram，不要 whatsapp"; they chose "只用 Telegram" over keeping the WhatsApp invite and fallback).

Approved by the user on 2026-12-07 ("可以") and built the same day: migration 0050, `supplier-chat`, the Suppliers, conversation and Ready-to-order pages. ADR-0012 is amended.

The mockups are in `pic/suppliers-telegram/`. `01-mock.py` makes them from the live pages by editing the DOM.

## What changes

| Where | Now | Proposed |
|---|---|---|
| Suppliers list, a supplier who has not tapped (01) | "Send their link on WhatsApp ›". Caption: messages are prepared for WhatsApp. | "Make their Telegram link ›". Caption: messages to them wait here until they tap, then go out on Telegram by themselves. A chip such as "1 message waiting" when something waits. |
| Suppliers list, link made (01, 02) | The link text, "Open WhatsApp to send it ›" and "Copy link" | A QR code of the link (the supplier scans it face to face), the link, "Copy link" and "Share…" (the phone's own share sheet: any app the owner chooses), "Cancel the link". On a phone the QR sits above the link. |
| Suppliers list, top note when the shop has no bot | "Until then: Stockvia prepares each message and you send it on WhatsApp." | "Telegram is not connected yet: messages to Suppliers wait until it is." |
| Track records | "WhatsApp (you send): cannot be allowed" | "Not on Telegram yet: cannot be allowed". The "WhatsApp Business ✓" channel is no longer offered. |
| A supplier's messages (03) | Title "· WhatsApp". Prepared messages with "Send it from WhatsApp ›". | Title "· Telegram". Banner with "Show their link ›". A message for a supplier who has not tapped is shown dashed as "Waiting: goes out on Telegram when they tap their link", with Cancel. |
| Ready to order (04) | "Request ready: send it from WhatsApp", a box to paste their WhatsApp reply, and "Ordered · send it from WhatsApp, then tap I sent it" | "Waiting for {supplier} to tap their Telegram link. It goes out on Telegram by itself after that." with "Show their link ›" and "Cancel request". No paste box and no "I sent it". |

## Behaviour behind it

- A message to a supplier who has not tapped is kept as **waiting**, never as a wa.me draft.
- When that supplier taps their link (the Telegram webhook binds the chat), everything waiting for them goes out on Telegram, oldest first. It is sent only while automatic sending is on; otherwise it joins the list that waits for Send or Cancel (ADR-0014).
- The link is still one-time: only its hash is kept, and it binds one chat (ADR-0012). It is shown in the browser that made it.

## What does not change

- Importing old chat exports at setup. WhatsApp and Telegram exports are history, not a channel.
- Everything outside ordering from suppliers: the customer shop's "Share on WhatsApp", food bank donations, staff enrolment links, refund drafts.

## Decisions on record

ADR-0012 is amended with the behaviour above (2026-12-07).
