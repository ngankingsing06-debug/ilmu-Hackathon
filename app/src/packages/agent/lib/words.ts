/**
 * The words of a message to a Supplier in the shop's language (review 2026-12-04 r2, n6): English
 * (the default), Malay or Simplified Chinese. Numbers, names and items are the same in every language.
 */
import { formatDate } from "./format.js";

export type MessageLanguage = "en" | "ms" | "zh";

const MS_MONTHS = ["Jan", "Feb", "Mac", "Apr", "Mei", "Jun", "Jul", "Ogo", "Sep", "Okt", "Nov", "Dis"];

/** "1 Dec 2026", "1 Dis 2026", "2026年12月1日". Throws when `value` is not a real YYYY-MM-DD date. */
export function dateIn(language: MessageLanguage, value: string, what: string): string {
  const english = formatDate(value, what);
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  if (language === "ms") return `${d} ${MS_MONTHS[m - 1]} ${y}`;
  if (language === "zh") return `${y}年${m}月${d}日`;
  return english;
}

/** How a price is said for a unit: "each" / "seunit" / "每件". */
export function perUnitIn(language: MessageLanguage, unit: string): string {
  if (language === "ms") return unit === "pcs" ? "seunit" : unit === "l" ? "seliter" : `se${unit}`;
  if (language === "zh") return unit === "pcs" ? "每件" : unit === "l" ? "每升" : `每${unit}`;
  return unit === "pcs" ? "each" : unit === "l" ? "per litre" : `per ${unit}`;
}

export const WORDS = {
  en: {
    cancelOrder: (shop: string, order: string) => `This is ${shop}. About our order ${order}, sent earlier: please cancel it. Sorry for the trouble.`,
    misread: (shop: string, order: string) => `This is ${shop}. About our order ${order}: we noted a price of yours wrongly. We will pay the prices you quoted. Sorry for the trouble.`,
    counterMany: (shop: string, date: string) => `This is ${shop}. Thank you for your quote. For delivery on ${date}, could you do:`,
    counterLine: (item: string, qty: string, unit: string, price: string, per: string) => `- ${item}: ${qty} ${unit} at ${price} ${per}`,
    hello: (s: string) => `Hello ${s},`,
    thanks: "Thank you.",
    orderIntro: (shop: string, date: string) => `This is ${shop}. We would like to order the following for delivery on ${date}:`,
    addOnIntro: (shop: string, date: string) => `This is ${shop}. In addition to the order we sent earlier today, we would like to order the following for delivery on ${date}:`,
    agreed: (parts: string[]) => `As agreed today: ${parts.join("; ")}.`,
    agreedItem: (item: string, price: string, per: string) => `${item} at ${price} ${per}`,
    agreedItemOn: (item: string, price: string, per: string, date: string) => `${item} at ${price} ${per}, delivery on ${date}`,
    note: (n: string) => `Note: ${n}`,
    confirm: "Please confirm that you can deliver. Thank you.",
    counter: (shop: string, qty: string, unit: string, item: string, price: string, per: string, date: string) =>
      `This is ${shop}. Thank you for your quote. For ${qty} ${unit} of ${item}, could you do ${price} ${per}, for delivery on ${date}?`,
    quoteIntro: (shop: string, date: string) => `This is ${shop}. Could you quote us for delivery on ${date}?`,
    quoteAsk: "Please tell us the price per unit, the delivery fee, any minimum order, the day it would arrive, and how long the price holds.",
    chase: (shop: string, date: string) => `This is ${shop}. A gentle reminder about our quote request for delivery on ${date}: could you send us your prices when you have a moment?`,
    combined: (shop: string, items: number, total: string, date: string) =>
      `This is ${shop}. We plan to order ${items} item${items === 1 ? "" : "s"} from you, ${total} in total, for delivery on ${date}.`,
    free: "Could you deliver this order free of charge?",
    discount: "Could you offer a discount for the combined order?",
    dealFree: "As agreed today: free delivery for this order.",
    invoiceAt: (shop: string, order: string, item: string, price: string, per: string) =>
      `This is ${shop}. About our order ${order}, sent earlier today: please invoice ${item} at ${price} ${per}, as agreed today.`,
    dealTotal: (total: string) => `As agreed today: ${total} for this order.`,
  },
  ms: {
    cancelOrder: (shop: string, order: string) => `Ini ${shop}. Mengenai pesanan kami ${order} yang dihantar tadi: sila batalkan. Maaf atas kesulitan.`,
    misread: (shop: string, order: string) => `Ini ${shop}. Mengenai pesanan kami ${order}: kami tersilap mencatat harga anda. Kami akan bayar harga yang anda sebut. Maaf atas kesulitan.`,
    counterMany: (shop: string, date: string) => `Ini ${shop}. Terima kasih atas sebut harga anda. Untuk penghantaran pada ${date}, boleh beri:`,
    counterLine: (item: string, qty: string, unit: string, price: string, per: string) => `- ${item}: ${qty} ${unit} pada ${price} ${per}`,
    hello: (s: string) => `Salam ${s},`,
    thanks: "Terima kasih.",
    orderIntro: (shop: string, date: string) => `Ini ${shop}. Kami ingin memesan barang berikut untuk penghantaran pada ${date}:`,
    addOnIntro: (shop: string, date: string) => `Ini ${shop}. Sebagai tambahan kepada pesanan yang kami hantar tadi, kami ingin memesan barang berikut untuk penghantaran pada ${date}:`,
    agreed: (parts: string[]) => `Seperti dipersetujui hari ini: ${parts.join("; ")}.`,
    agreedItem: (item: string, price: string, per: string) => `${item} pada ${price} ${per}`,
    agreedItemOn: (item: string, price: string, per: string, date: string) => `${item} pada ${price} ${per}, dihantar pada ${date}`,
    note: (n: string) => `Nota: ${n}`,
    confirm: "Sila sahkan anda boleh menghantar. Terima kasih.",
    counter: (shop: string, qty: string, unit: string, item: string, price: string, per: string, date: string) =>
      `Ini ${shop}. Terima kasih atas sebut harga anda. Untuk ${qty} ${unit} ${item}, boleh beri ${price} ${per}, untuk penghantaran pada ${date}?`,
    quoteIntro: (shop: string, date: string) => `Ini ${shop}. Boleh beri sebut harga untuk penghantaran pada ${date}?`,
    quoteAsk: "Sila nyatakan harga seunit, caj penghantaran, pesanan minimum (jika ada), hari barang tiba dan berapa lama harga ini sah.",
    chase: (shop: string, date: string) => `Ini ${shop}. Sekadar peringatan mesra tentang permintaan sebut harga kami untuk penghantaran pada ${date}: boleh hantar harga anda bila ada masa?`,
    combined: (shop: string, items: number, total: string, date: string) =>
      `Ini ${shop}. Kami merancang untuk memesan ${items} item daripada anda, berjumlah ${total}, untuk penghantaran pada ${date}.`,
    free: "Boleh hantar pesanan ini secara percuma?",
    discount: "Boleh beri diskaun untuk pesanan gabungan ini?",
    dealFree: "Seperti dipersetujui hari ini: penghantaran percuma untuk pesanan ini.",
    invoiceAt: (shop: string, order: string, item: string, price: string, per: string) =>
      `Ini ${shop}. Mengenai pesanan kami ${order} yang dihantar tadi: sila invois ${item} pada ${price} ${per}, seperti dipersetujui hari ini.`,
    dealTotal: (total: string) => `Seperti dipersetujui hari ini: ${total} untuk pesanan ini.`,
  },
  zh: {
    cancelOrder: (shop: string, order: string) => `这里是 ${shop}。关于我们稍早发出的订单 ${order}：请取消。抱歉添麻烦了。`,
    misread: (shop: string, order: string) => `这里是 ${shop}。关于我们的订单 ${order}：我们把您的价格记错了，会按您报的价格付款。抱歉添麻烦了。`,
    counterMany: (shop: string, date: string) => `这里是 ${shop}。谢谢您的报价。${date} 送货，能否按以下价格：`,
    counterLine: (item: string, qty: string, unit: string, price: string, per: string) => `- ${item}：${qty} ${unit}，${per} ${price}`,
    hello: (s: string) => `${s} 您好，`,
    thanks: "谢谢。",
    orderIntro: (shop: string, date: string) => `这里是 ${shop}。我们想订购以下商品，送货日期 ${date}：`,
    addOnIntro: (shop: string, date: string) => `这里是 ${shop}。在今天稍早发出的订单之外，我们想追加订购以下商品，送货日期 ${date}：`,
    agreed: (parts: string[]) => `今天已谈定：${parts.join("；")}。`,
    agreedItem: (item: string, price: string, per: string) => `${item} ${per} ${price}`,
    agreedItemOn: (item: string, price: string, per: string, date: string) => `${item} ${per} ${price}，${date} 送货`,
    note: (n: string) => `备注：${n}`,
    confirm: "请确认能否送货。谢谢。",
    counter: (shop: string, qty: string, unit: string, item: string, price: string, per: string, date: string) =>
      `这里是 ${shop}。谢谢您的报价。${item} ${qty} ${unit}，能否按${per} ${price}，于 ${date} 送货？`,
    quoteIntro: (shop: string, date: string) => `这里是 ${shop}。能否为 ${date} 送货报个价？`,
    quoteAsk: "请告知单价、运费、最低起订量（如有）、到货日期，以及报价有效期。",
    chase: (shop: string, date: string) => `这里是${shop}。温馨提醒：关于我们${date}送货的询价，方便时请回复报价。`,
    combined: (shop: string, items: number, total: string, date: string) =>
      `这里是 ${shop}。我们计划向您订购 ${items} 种商品，合计 ${total}，送货日期 ${date}。`,
    free: "这张订单能否免运费？",
    discount: "这张合并订单能否给个折扣？",
    dealFree: "今天已谈定：本单免运费。",
    invoiceAt: (shop: string, order: string, item: string, price: string, per: string) =>
      `这里是 ${shop}。关于我们今天稍早发出的订单 ${order}：${item} 请按今天谈定的${per} ${price} 开具发票。`,
    dealTotal: (total: string) => `今天已谈定：本单合计 ${total}。`,
  },
} as const;
