// The words for a manual purchase's transport and payment choices (user 2026-12-08). In a file of their own, not in
// the client form: a server page that imports a value from a "use client" file gets an empty stand-in for it.
export const TRANSPORT_WORDS = { supplier_delivers: "Supplier delivers", self_pickup: "We collect", lalamove: "Lalamove", other: "Other" } as const;
export const PAYMENT_WORDS = { bank_transfer: "Bank transfer", cash_on_delivery: "Cash on delivery", credit_terms: "Credit terms", ewallet: "E-wallet", other: "Other" } as const;
