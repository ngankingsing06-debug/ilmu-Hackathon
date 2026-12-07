import type { ShopSet } from "./types.js";

export type ShareLocale = "en" | "zh" | "ms";

export interface ShareMessage {
  text: string;
  /** Opens WhatsApp on the Owner's own phone with the text ready; the Owner picks who gets it. Stockvia sends nothing. */
  whatsapp: string;
  /** The set the message names, if any. */
  set: { a: string; b: string; saving: number } | null;
}

const MONEY = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "RM 1,195.20": with thousands separators, as the shop page writes it. */
const rm = (n: number) => `RM ${MONEY.format(n)}`;

/**
 * "Share your shop page" (board 3, screen 13; spec "Bringing customers to the page"): one ready-made message
 * with the shop link. It mentions the shop's door delivery only when the shop has a delivery area, and a set
 * only when that set can be sold in person (it has a POS key) and can be ordered now; otherwise no set is named.
 */
export function shareMessage(input: {
  link: string; locale: ShareLocale; areas: string[]; sets: ShopSet[];
  /** Festival Kits on the page (ticket real-shop/15): the first one that can be bought in person is named. */
  kits?: { id: number; title: string; batch: number; saving: number; atCounter: boolean }[];
}): ShareMessage {
  const kit = input.kits?.find((k) => k.atCounter) ?? null;
  const kitLink = kit ? `${input.link}/kit/${kit.id}` : "";
  const set = input.sets.find((s) => s.atCounter && s.orderable) ?? null;
  const areas = input.areas.join(", ");
  const door = input.areas.length > 0;
  const lines: string[] = [];
  if (input.locale === "zh") {
    lines.push(door ? `看看现在有什么货，可以预留到店自取，或在 ${areas} 一带由本店送货、货到付款：` : "看看现在有什么货，可以预留到店自取、到店付款：");
    lines.push(input.link);
    if (set) lines.push(set.saving > 0 ? `本周套装：${set.a.name} + ${set.b.name}，省 ${rm(set.saving)}。` : `本周套装：${set.a.name} + ${set.b.name}。`);
    if (kit) lines.push(kit.saving > 0 ? `节日材料包：${kit.title}（${kit.batch} 个），省 ${rm(kit.saving)}，已有的材料可以不选：${kitLink}` : `节日材料包：${kit.title}（${kit.batch} 个），已有的材料可以不选：${kitLink}`);
  } else if (input.locale === "ms") {
    lines.push(door ? `Lihat stok kami dan tempah untuk ambil sendiri, atau penghantaran kedai di kawasan ${areas} dengan bayaran di pintu:` : "Lihat stok kami dan tempah untuk ambil sendiri, bayar di kaunter:");
    lines.push(input.link);
    if (set) lines.push(set.saving > 0 ? `Minggu ini: set ${set.a.name} + ${set.b.name}, jimat ${rm(set.saving)}.` : `Minggu ini: set ${set.a.name} + ${set.b.name}.`);
    if (kit) lines.push(kit.saving > 0 ? `Kit perayaan: ${kit.title} (${kit.batch}), jimat ${rm(kit.saving)}; nyahtanda bahan yang anda sudah ada: ${kitLink}` : `Kit perayaan: ${kit.title} (${kit.batch}); nyahtanda bahan yang anda sudah ada: ${kitLink}`);
  } else {
    lines.push(door ? `See what's in stock and order for pickup, or delivery in the ${areas} area paid at the door:` : "See what's in stock and reserve for pickup, paid at the counter:");
    lines.push(input.link);
    if (set) lines.push(set.saving > 0 ? `This week: ${set.a.name} + ${set.b.name} set, save ${rm(set.saving)}.` : `This week: ${set.a.name} + ${set.b.name} set.`);
    if (kit) lines.push(kit.saving > 0 ? `Festival kit: ${kit.title} for ${kit.batch}, save ${rm(kit.saving)}; untick what you already have: ${kitLink}` : `Festival kit: ${kit.title} for ${kit.batch}; untick what you already have: ${kitLink}`);
  }
  const text = lines.join("\n");
  return { text, whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}`, set: set ? { a: set.a.name, b: set.b.name, saving: set.saving } : null };
}
