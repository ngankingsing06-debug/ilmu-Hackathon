// The shop's search (pic/v3-customer/02; reviews 2026-12-07 r1 and r2): a code match, no model. Every word the
// customer types must be a whole word of the item's name or shelf, in any order; sizes count the same however they
// are written ("8-inch", "8 in", 8", "8 inches", "8 寸", "8 inci"); a plural finds the singular; and the everyday
// Chinese and Malay words for what the shop sells (the placeholder's own "面粉、牛油、8 寸模" and "tepung, mentega,
// loyang 8 inci") stand for the English words the items are named with.
import { SIZE_UNIT_WORDS, unitLabel } from "./variants";

/**
 * Chinese and Malay words → the English words that may stand for them in an item's name. The longer term is read
 * first ("糖粉" icing sugar before "糖" sugar), so a phrase keeps its own meaning.
 */
const WORDS: [string, string[]][] = ([
  // Flours and starches
  ["低筋面粉", ["cake flour"]], ["蛋糕粉", ["cake flour"]], ["高筋面粉", ["bread flour"]], ["面包粉", ["bread flour"]],
  ["中筋面粉", ["plain flour"]], ["普通面粉", ["plain flour"]], ["玉米淀粉", ["corn flour", "cornflour", "corn starch"]], ["粟粉", ["corn flour", "cornflour"]],
  ["木薯粉", ["tapioca"]], ["糯米粉", ["glutinous rice flour"]], ["米粉", ["rice flour"]], ["面粉", ["flour"]],
  ["tepung kek", ["cake flour"]], ["tepung roti", ["bread flour"]], ["tepung gandum", ["plain flour", "flour"]], ["tepung jagung", ["corn flour", "cornflour"]],
  ["tepung ubi", ["tapioca"]], ["tepung pulut", ["glutinous rice flour"]], ["tepung beras", ["rice flour"]], ["tepung", ["flour"]],
  // Sugar, fats, dairy
  ["糖粉", ["icing sugar"]], ["细砂糖", ["caster sugar"]], ["幼糖", ["caster sugar"]], ["红糖", ["brown sugar"]], ["糖", ["sugar"]],
  ["gula aising", ["icing sugar"]], ["gula kastor", ["caster sugar"]], ["gula perang", ["brown sugar"]], ["gula", ["sugar"]],
  ["牛油", ["butter"]], ["黄油", ["butter"]], ["植物牛油", ["margarine"]], ["mentega", ["butter", "margarine"]], ["marjerin", ["margarine"]],
  ["鲜奶油", ["cream"]], ["淡奶油", ["cream"]], ["奶油", ["cream"]], ["krim", ["cream"]],
  ["奶油奶酪", ["cream cheese"]], ["芝士", ["cheese"]], ["奶酪", ["cheese"]], ["keju krim", ["cream cheese"]], ["keju", ["cheese"]],
  ["奶粉", ["milk powder"]], ["炼奶", ["condensed milk"]], ["淡奶", ["evaporated milk"]], ["牛奶", ["milk"]],
  ["susu tepung", ["milk powder"]], ["susu pekat", ["condensed milk"]], ["susu cair", ["evaporated milk"]], ["susu", ["milk"]],
  ["椰浆", ["coconut milk"]], ["santan", ["coconut milk"]], ["kelapa", ["coconut"]],
  ["鸡蛋", ["egg"]], ["蛋", ["egg"]], ["telur", ["egg"]],
  // Chocolate, flavours, fillings
  ["可可粉", ["cocoa powder"]], ["可可", ["cocoa"]], ["koko", ["cocoa"]], ["巧克力", ["chocolate"]], ["朱古力", ["chocolate"]], ["coklat", ["chocolate"]],
  ["香草", ["vanilla"]], ["vanila", ["vanilla"]], ["班兰", ["pandan"]], ["香兰", ["pandan"]],
  ["黄梨", ["pineapple"]], ["凤梨", ["pineapple"]], ["菠萝", ["pineapple"]], ["nanas", ["pineapple"]],
  ["莲蓉", ["lotus"]], ["teratai", ["lotus"]], ["果酱", ["jam"]], ["jem", ["jam"]],
  ["杏仁", ["almond"]], ["badam", ["almond"]], ["花生", ["peanut"]], ["kacang tanah", ["peanut"]], ["kacang", ["peanut", "nut"]],
  ["酵母", ["yeast"]], ["yis", ["yeast"]], ["泡打粉", ["baking powder"]], ["苏打粉", ["baking soda", "soda"]], ["serbuk penaik", ["baking powder"]],
  ["彩针", ["sprinkles"]], ["翻糖", ["fondant"]],
  // Bakeware, tools, packaging
  ["蛋糕模", ["cake tin"]], ["烤模", ["tin", "mould", "mold", "pan"]], ["模具", ["tin", "mould", "mold", "pan"]], ["模", ["tin", "mould", "mold", "pan"]],
  ["烤盘", ["tray", "pan"]], ["loyang", ["tin", "pan", "tray"]], ["acuan", ["mould", "mold", "tin"]],
  ["蛋糕板", ["cake board", "board"]], ["底板", ["board"]], ["盒子", ["box"]], ["盒", ["box"]], ["kotak", ["box"]],
  ["烘焙纸", ["baking paper", "paper"]], ["油纸", ["baking paper", "paper"]], ["kertas", ["paper"]],
  ["裱花袋", ["piping bag"]], ["裱花嘴", ["nozzle", "tip"]], ["罐", ["jar"]], ["balang", ["jar"]],
  ["月饼", ["mooncake"]], ["蛋糕", ["cake"]], ["kek", ["cake"]], ["饼干", ["cookie", "biscuit"]], ["biskut", ["cookie", "biscuit"]], ["挞", ["tart"]],
] as [string, string[]][]).sort((a, b) => b[0].length - a[0].length);

const CJK = /[㐀-鿿]/;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The shelf's own units (variants.ts, so a size the shelf reads is one search reads), and the Chinese and Malay
// words for inch, which only a customer types.
const UNIT_WORDS = ["inci", "寸", ...SIZE_UNIT_WORDS].sort((a, b) => b.length - a.length);
const SIZE = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*-?\\s*(${UNIT_WORDS.map(escape).join("|")})(?![a-z])`, "g");

/** "8-inch" / "8 in" / 8" / "8 inches" / "8 寸" / "8 inci" → "8in"; "1 kg" → "1kg"; "10 m" → "10m". */
function sizesTogether(text: string): string {
  return text.toLowerCase().replace(SIZE, (_, n: string, unit: string) => `${n}${(unitLabel(unit) ?? "in").toLowerCase()}`);
}

const singular = (word: string) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

/** The search as groups of words; an item answers a group when it has any one of the group's words. */
function groups(query: string): string[][] {
  let rest = ` ${sizesTogether(query)} `;
  const found: string[][] = [];
  for (const [term, english] of WORDS) {
    const pattern = CJK.test(term) ? new RegExp(escape(term), "g") : new RegExp(`(?<=[\\s,;/])${escape(term)}(?=[\\s,;/])`, "g");
    rest = rest.replace(pattern, () => {
      found.push(english);
      return " ";
    });
  }
  // Characters left over next to a word that was read ("鲜" before 奶油) only narrow it; alone they are the search.
  const words = rest.split(/[\s,;/]+/).filter(Boolean).filter((w) => !(found.length && CJK.test(w)));
  return [...found, ...words.map((w) => [singular(w)])];
}

/** Whether an item answers the search: false for an empty one. */
export function searchMatches(query: string, item: { name: string; category: string | null }): boolean {
  const asked = groups(query);
  if (asked.length === 0) return false;
  const text = ` ${sizesTogether(`${item.name} ${item.category ?? ""}`).replace(/[^a-z0-9.]+/g, " ")} `;
  // A whole word (or phrase), with its plural: "tin" finds "tins", "pan" does not find "pandan".
  const has = (word: string) => new RegExp(` ${escape(word.replace(/[^a-z0-9.]+/g, " ").trim())}(e?s)? `).test(text);
  return asked.every((alternatives) => alternatives.some(has));
}

/**
 * "Nothing matches": a WhatsApp link to the shop's own number with a message about the search (in the reader's
 * language, pic/v3-customer/02), so the customer asks the shop instead of leaving. Malaysian numbers: a leading 0
 * becomes 60. Null without a number.
 */
export function askShopLink(phone: string, message: string): string | null {
  const digits = phone.replace(/[^0-9]/g, "");
  if (digits.length < 8) return null;
  const number = digits.startsWith("60") ? digits : digits.startsWith("0") ? `6${digits}` : digits;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
