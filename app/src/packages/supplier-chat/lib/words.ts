/**
 * What the shop's bot says to Suppliers, and the notes the Owner reads. Suppliers get English, as every
 * prepared Supplier message does today; the notes are translated on the Owner's screens.
 */
export function words(shop: string) {
  return {
    invite: (supplier: string, link: string, code: string) =>
      `Hi ${supplier}, this is ${shop}. We now send quote requests and orders on Telegram. Please tap this link once and press Start: ${link}\n\nIf Telegram opens the chat but does not connect, send this message there: /start ${code}`,
    welcome: `Connected. ${shop} will send you quote requests and orders here. Reply here as you would on WhatsApp.`,
    already: `You are already connected to ${shop}. Reply here as you would on WhatsApp.`,
    refused: `Sorry, that link does not work. Please ask ${shop} to send you a new one.`,
    stranger: `Hi! This chat is for ${shop}'s Suppliers. Please tap the link ${shop} sent you to connect.`,
    /** A plain /start: the link opened the chat but lost its code on the way (seen from WhatsApp on a phone). */
    startWithoutCode: `Hi! The link opened this chat but did not bring its code. Please send /start and the code from ${shop}'s message, like this: /start AbC123 (the code is the part of the link after start=).`,
    /** The log's note for a message kept until the Supplier taps their link. */
    waitsForLink: (supplier: string) => `Waiting for ${supplier} to tap their Telegram link`,
    whyRefused: "A wrong or used Telegram link",
    whyStranger: "Not a Supplier: no link tapped",
    tooLarge: (size: string, max: string) => `The file is ${size}, more than the ${max} Stockvia keeps.`,
    openInTelegram: "Open it in Telegram.",
    referenceOnly: "Kept as a Telegram file only. Open it in Telegram.",
  };
}
