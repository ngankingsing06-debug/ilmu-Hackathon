/** A message the agent prepared. The Owner reads `text`, then taps `link` to send it themselves. */
export interface PreparedMessage {
  /** Plain text, exactly as it will appear in WhatsApp. */
  text: string;
  /** wa.me link that opens the Supplier's chat with `text` already typed in. */
  link: string;
}

const WHATSAPP_NUMBER = /^\d{8,15}$/;

/**
 * https://wa.me/<digits>?text=<encodeURIComponent(text)>.
 * `number` is digits only, 8–15 long, country code first; anything else throws.
 * Opening the link only fills the chat box: the Owner still has to press send (ADR-0003).
 */
export function whatsappLink(number: string, text: string): string {
  if (!WHATSAPP_NUMBER.test(number)) {
    throw new Error(
      `WhatsApp number must be 8 to 15 digits with the country code first and no "+", spaces or dashes; got "${number}"`,
    );
  }
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/** Pairs a text with the link that pre-fills it for one Supplier's WhatsApp number. */
export function prepare(whatsapp: string, text: string): PreparedMessage {
  return { text, link: whatsappLink(whatsapp, text) };
}
