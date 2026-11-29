# The AI agent prepares; a person presses send at the end; it never handles money

In the product pitch the AI agent places orders, negotiates prices and handles Returns, but in the MVP the agent only "prepares": it generates a purchase order for each Supplier, writes price-negotiation messages based on past purchase prices, and writes Return requests with photos and quantities. After the Owner presses OK and confirms, the system opens WhatsApp with the message filled in, and it is sent from the Owner's own number. Payment only records a status (paid, unpaid, monthly billing, due date). Reasons: a real bakery and real Suppliers involve real money, and connecting a payment gateway needs merchant KYC, which cannot be done in a week; Terms 16.2 forbids collecting financial account details; an AI negotiating prices with Suppliers on its own in the Owner's name could harm real business relationships; the score looks at "does what it claims", so fake automatic payment would be a risk rather than a plus. Fully automatic ordering, payment and negotiation are presented as the roadmap.

## Consequences

- Every outgoing message passes through the Owner's phone, so the system needs no WhatsApp Business API and no template approval.
- "Has the Supplier replied, and how did the Return turn out" needs the Owner to tap to update the status; the system cannot receive the Supplier's replies.
