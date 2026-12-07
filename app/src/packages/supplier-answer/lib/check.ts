const HANDOFF = {
  en: "Thank you for your message. The shop owner will read it and reply to you here.",
  ms: "Terima kasih. Tauke kedai akan baca mesej ini dan balas di sini.",
  zh: "收到，谢谢。老板会看您的信息，并在这里回复您。",
};
const MALAY = /\b(boleh|tak|nak|bila|hantar|kedai|harga|berapa|dah|saya|kami|terima|kasih|tauke|esok|hari|stok|habis|sempat|belum|bayar|barang|pukul|buka|tutup|macam|mana|sudah|lagi|minggu)\b/i;

/**
 * What a Supplier gets when the Owner must answer: written here, not by the model, in the language of the
 * Supplier's message (Chinese characters: Chinese; Malay words: Malay; else English). It promises nothing.
 */
export function handoffReply(message: string): string {
  return /[\u4e00-\u9fff]/.test(message) ? HANDOFF.zh : MALAY.test(message) ? HANDOFF.ms : HANDOFF.en;
}

/** The longest answer sent: a few short sentences. */
export const MAX_REPLY = 700;

/** Money amounts in a text ("RM 8.70", "rm9", "MYR 1,250.00", "8.70 ringgit"), as numbers. */
function amounts(text: string): number[] {
  const found = [
    ...text.matchAll(/(?:RM|MYR)\s*(\d[\d,]*(?:\.\d+)?)/gi),
    ...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:ringgit|RM\b|MYR\b)/gi),
  ];
  return found.map((m) => Number(m[1]!.replace(/,/g, ""))).filter((n) => Number.isFinite(n));
}

/** Words that agree to something. Only the Owner (or the negotiation loop's own counter-offer) agrees. */
const AGREES = /\b(accept(ed|s)?|agree(d|s)?|deal|setuju|bersetuju)\b|同意|接受|成交/i;

/**
 * Whether the model's reply may go out as written; returns why not, or null. Two things never go out, whatever
 * the model was told: an amount of money the shop's records (the facts) do not hold, and words that agree to
 * something. A refused reply costs little: the Supplier gets the hand-off line and the Owner reads the message.
 */
export function refuse(reply: string, { facts }: { facts: string }): string | null {
  if (reply.length > MAX_REPLY) return "the answer was too long";
  const known = new Set(amounts(facts));
  const invented = amounts(reply).find((n) => !known.has(n));
  if (invented !== undefined) return `the answer named RM ${invented.toFixed(2)}, which is not in the shop's records`;
  if (AGREES.test(reply)) return "the answer agreed to something, which only you do";
  return null;
}
