/**
 * Supplier quote chats in Malay, English, Chinese and mixed, as WhatsApp (iOS and Android) text
 * exports and one Telegram Desktop JSON export. Line shapes are from the team's memory of real
 * exports (research note: "verify against a real export"). Every quote's true values are in the
 * ground truth with the file and line (or Telegram message id) it is read from.
 */
import type { Sku, Supplier, SupplierCode } from "./catalogue.js";
import { SUPPLIERS } from "./catalogue.js";
import { costOn } from "./prices.js";

export interface QuoteTruth {
  id: string;
  supplier: string;
  file: string;
  /** Line in a .txt export (1 = first line); null for Telegram. */
  line: number | null;
  /** Telegram message id; null for WhatsApp. */
  messageId: number | null;
  quotedOn: string;
  sku: string;
  product: string;
  packUnits: number;
  packLabel: string;
  /** RM for one Supplier pack. */
  packPrice: number;
  /** RM per retail unit (packPrice / packUnits). */
  unitPrice: number;
  /** How the message states the price, and the number it writes. */
  per: "pack" | "unit" | "kg";
  statedPrice: number;
  minimum: { kind: "rm" | "packs" | "pcs" | "kg-below"; value: number } | null;
  validFrom: string | null;
  validUntil: string | null;
  freeDeliveryAbove: number | null;
  language: "ms" | "en" | "zh" | "mixed";
  variants: string[];
  supersedes: string | null;
  supersededBy: string | null;
  /** The Supplier's own cost for this item in that month (RM per retail unit): the baseline. */
  baselineUnitCost: number;
  /** unitPrice / baseline, 2 decimals. */
  overBaseline: number;
}

interface Msg {
  at: string;
  from: "owner" | "supplier";
  text: string;
  quotes?: QuoteDraft[];
}

type QuoteDraft = Omit<QuoteTruth, "id" | "supplier" | "file" | "line" | "messageId" | "quotedOn" | "supersedes" | "supersededBy" | "baselineUnitCost" | "overBaseline"> & { key: string; supersedes?: string };

const OWNER_NAME = "SMP-Owner";
const rm = (n: number) => n.toFixed(2);
const tenSen = (n: number) => Math.round(n * 10) / 10;

export interface ChatFile {
  path: string;
  text: string;
}

/**
 * What each Supplier calls the items quoted in its chat, as the shop's setup sheet lists them (`supplier_items`
 * names): the words the chat reader matches. Two items may share a short name (both cookie jars are "饼干罐").
 */
export type SupplierNames = Map<string, string[]>;

export function buildChats(catalogue: Sku[]): { files: ChatFile[]; quotes: QuoteTruth[]; names: SupplierNames } {
  const names: SupplierNames = new Map();
  const say = (s: Sku, words: string[]) => names.set(s.code, words);
  const sku = (pred: (s: Sku) => boolean, what: string) => {
    const found = catalogue.find(pred);
    if (!found) throw new Error(`chat item not in the catalogue: ${what}`);
    return found;
  };
  const v = (variant: string, size?: string) => sku((s) => s.variant === variant && (size === undefined || s.size === size), `${variant} ${size ?? ""}`);
  const brand = (b: string, variant: string, size: string) => sku((s) => s.brand === `SMP-${b}` && s.variant === variant && s.size === size, `${b} ${variant} ${size}`);
  /** The pack price a Supplier would quote on a date: own cost × pack, to 10 sen, × a markup. */
  const pack = (s: Sku, date: string, markup = 1) => tenSen(costOn(s, date) * s.pack.units * markup);
  const q = (s: Sku, date: string, packPrice: number, extra: Partial<QuoteDraft> & { key: string; language: QuoteDraft["language"] }): QuoteDraft => ({
    sku: s.code, product: s.name, packUnits: s.pack.units, packLabel: s.pack.label, packPrice,
    unitPrice: Math.round((packPrice / s.pack.units) * 10_000) / 10_000, per: "pack", statedPrice: packPrice, minimum: null, validFrom: null,
    validUntil: null, freeDeliveryAbove: null, variants: [], ...extra,
  });

  const threads: Record<SupplierCode, Msg[]> = {} as Record<SupplierCode, Msg[]>;

  // Flour distributor, Malay, WhatsApp iOS.
  {
    const cake = brand("Mawar", "Cake flour", "1 kg"), bread = brand("Mawar", "Bread flour", "1 kg"), caster = brand("Manis Jaya", "Caster sugar", "1 kg");
    const rice = v("Rice flour"), sack = v("Plain flour", "25 kg sack");
    say(cake, ["tepung kek mawar 1kg"]);
    say(bread, ["tepung roti mawar 1kg", "tepung roti"]);
    say(caster, ["gula kastor manis jaya 1kg", "gula kastor 1kg"]);
    say(rice, ["tepung beras 500g"]);
    say(sack, ["tepung gandum bintang gandum karung 25kg", "tepung gandum bintang gandum"]);
    const d1 = "2026-01-05", d2 = "2026-11-02";
    const terms = { validUntil: "2026-01-31", minimum: { kind: "rm" as const, value: 300 }, freeDeliveryAbove: 500, language: "ms" as const };
    const breadRight = pack(bread, d1);
    const breadWrong = tenSen(breadRight + 1.2);
    const perKg = Math.round((pack(sack, d2) / 25) * 100) / 100;
    threads.FLOUR = [
      { at: `${d1}T09:12:05`, from: "owner", text: "Salam Encik Rahim, minta harga tepung kek Mawar 1kg, tepung roti Mawar 1kg dengan gula kastor Manis Jaya untuk stok CNY" },
      { at: `${d1}T09:40:12`, from: "supplier", text: `Wsalam boss. Tepung kek Mawar 1kg sekotak 12 pek RM${rm(pack(cake, d1))}`, quotes: [q(cake, d1, pack(cake, d1), { key: "flour-cake", ...terms })] },
      { at: `${d1}T09:40:48`, from: "supplier", text: `Tepung roti Mawar 1kg sekotak 12 RM${rm(breadWrong)}, gula kastor 1kg sebal 20 pek RM${rm(pack(caster, d1))}`, quotes: [q(bread, d1, breadWrong, { key: "flour-bread-wrong", ...terms, variants: ["corrected-later"] }), q(caster, d1, pack(caster, d1), { key: "flour-caster", ...terms, variants: ["two-quotes-one-line"] })] },
      { at: `${d1}T09:41:30`, from: "supplier", text: "Min order RM300, free delivery atas RM500. Harga sampai 31/01/2026" },
      { at: `${d1}T09:55:02`, from: "owner", text: "Ok noted. Tepung beras ada?" },
      { at: `${d1}T10:02:19`, from: "supplier", text: `Tepong beras 500g ctn 20 RM${rm(pack(rice, d1))}`, quotes: [q(rice, d1, pack(rice, d1), { key: "flour-rice", ...terms, variants: ["typo"] })] },
      { at: `${d1}T10:15:44`, from: "supplier", text: `Sorry boss silap taip, tepung roti RM${rm(breadRight)} sekotak bukan RM${rm(breadWrong)}`, quotes: [q(bread, d1, breadRight, { key: "flour-bread-right", ...terms, variants: ["correction"], supersedes: "flour-bread-wrong" })] },
      { at: `${d1}T10:16:03`, from: "owner", text: "Ok, nanti saya order hari Isnin" },
      { at: `${d2}T08:30:10`, from: "supplier", text: `Boss, harga baru bulan 11: tepung gandum Bintang Gandum karung 25kg RM${rm(perKg)}/kg`, quotes: [q(sack, d2, Math.round(perKg * 25 * 100) / 100, { key: "flour-sack-per-kg", language: "ms", per: "kg", statedPrice: perKg, validFrom: "2026-11-01", variants: ["per-kg"] })] },
      { at: `${d2}T08:31:00`, from: "supplier", text: `Tepung kek Mawar 1kg sekotak 12 RM${rm(pack(cake, d2))}, harga sampai 30/11/2026`, quotes: [q(cake, d2, pack(cake, d2), { key: "flour-cake-nov", language: "ms", validUntil: "2026-11-30", variants: ["expiry"] })] },
    ];
  }

  // Dairy, English, WhatsApp Android.
  {
    const butter = brand("Lembu Emas", "Unsalted butter", "250 g"), cream = v("Whipping cream"), cheese = v("Cream cheese block");
    say(butter, ["lembu emas unsalted 250g", "butter unsalted 250g", "butter"]);
    say(cream, ["whipping cream 1l"]);
    say(cheese, ["cream cheese block 1kg"]);
    const d0 = "2025-06-20", d1 = "2025-12-01", d2 = "2026-11-20";
    const butterJuly = costOn(butter, "2025-07");
    const butterPack = pack(butter, d1);
    const counter = Math.round(butterPack * 0.96);
    const agreed = Math.round(butterPack * 0.98);
    const cheesePerKg = Math.round(costOn(cheese, d2) * 100) / 100;
    threads.DAIRY = [
      { at: `${d0}T10:05:00`, from: "supplier", text: `Hi boss, FYI butter price up from 1 July. Lembu Emas unsalted 250g will be RM${rm(butterJuly)} per pc, ctn 40pcs`, quotes: [q(butter, d0, Math.round(butterJuly * 40 * 100) / 100, { key: "dairy-butter-july", language: "en", per: "unit", statedPrice: butterJuly, validFrom: "2025-07-01", variants: ["per-unit", "price-rise-notice"] })] },
      { at: `${d1}T14:20:00`, from: "owner", text: "Hi Kevin pls quote butter and cream for Dec" },
      { at: `${d1}T14:32:00`, from: "supplier", text: `Hi boss, Butter unsalted 250g ctn 40pcs RM ${rm(butterPack)}, free delivery above RM 800, price valid till 31/12/2025`, quotes: [q(butter, d1, butterPack, { key: "dairy-butter-dec", language: "en", validUntil: "2025-12-31", freeDeliveryAbove: 800, variants: ["expiry"] })] },
      { at: `${d1}T14:33:00`, from: "supplier", text: `Whipping cream 1L ctn 12 RM ${rm(pack(cream, d1))}`, quotes: [q(cream, d1, pack(cream, d1), { key: "dairy-cream-dec", language: "en", validUntil: "2025-12-31", freeDeliveryAbove: 800 })] },
      { at: `${d1}T14:50:00`, from: "owner", text: `Can do RM ${counter} per ctn for butter? I take 5 ctn` },
      { at: `${d1}T15:10:00`, from: "supplier", text: `Ok boss RM ${agreed} per ctn if 5 ctn and above`, quotes: [q(butter, d1, agreed, { key: "dairy-butter-counter", language: "en", minimum: { kind: "packs", value: 5 }, validUntil: "2025-12-31", variants: ["counter-offer-reply"] })] },
      { at: `${d2}T11:00:00`, from: "supplier", text: `Cream cheese block 1kg RM${rm(cheesePerKg)} per kg, carton 12 blocks. Valid till 31/12/2026`, quotes: [q(cheese, d2, Math.round(cheesePerKg * 12 * 100) / 100, { key: "dairy-cheese-per-kg", language: "en", per: "kg", statedPrice: cheesePerKg, validUntil: "2026-12-31", variants: ["per-kg"] })] },
    ];
  }

  // Chocolate importer, English with some Malay, Telegram JSON.
  {
    const dark = v("Dark compound chocolate"), cocoa500 = v("Cocoa powder", "500 g"), cocoa1 = v("Cocoa powder", "1 kg");
    say(dark, ["dark compound 1kg"]);
    say(cocoa500, ["cocoa powder 500g"]);
    say(cocoa1, ["cocoa powder 1kg"]);
    const d1 = "2026-02-03", d2 = "2026-11-25";
    const over = pack(cocoa1, d2, 1.15);
    threads.CHOC = [
      { at: "2025-02-20T16:00:00", from: "supplier", text: "Hi, cocoa bean prices went up a lot. From March all chocolate and cocoa +20%." },
      { at: `${d1}T10:15:00`, from: "supplier", text: `Dark compound 1kg, 10 per ctn RM${rm(pack(dark, d1))}. Cocoa powder 500g ctn 20 RM${rm(pack(cocoa500, d1))}`, quotes: [q(dark, d1, pack(dark, d1), { key: "choc-dark", language: "mixed", validUntil: "2026-02-28", minimum: { kind: "rm", value: 500 } }), q(cocoa500, d1, pack(cocoa500, d1), { key: "choc-cocoa500", language: "mixed", validUntil: "2026-02-28", minimum: { kind: "rm", value: 500 }, variants: ["two-quotes-one-message"] })] },
      { at: `${d1}T10:16:00`, from: "supplier", text: "Harga sah sampai 28/02/2026, min order RM500" },
      { at: `${d2}T09:30:00`, from: "supplier", text: `Cocoa powder 1kg now RM${rm(over)} per ctn of 12, valid until 15/12/2026`, quotes: [q(cocoa1, d2, over, { key: "choc-cocoa1-over", language: "en", validUntil: "2026-12-15", variants: ["over-baseline-15"] })] },
      { at: `${d2}T09:45:00`, from: "owner", text: "Why so high? Last month was lower" },
    ];
  }

  // Packaging, Chinese, WhatsApp iOS.
  {
    const box8 = sku((s) => s.variant === "Cake box" && s.sizeInch === 8, "cake box 8"), board8 = sku((s) => s.role === "board8", "board 8");
    const jar = sku((s) => s.role === "cookieJar", "cookie jar"), mooncakeBox = v("Mooncake box 4 pcs");
    const jar1l = sku((s) => s.variant === "Cookie jar" && s.size === "1 L", "cookie jar 1 L");
    say(box8, ["8寸蛋糕盒"]);
    say(board8, ["8寸蛋糕底板"]);
    say(jar, ["饼干罐 500ml", "饼干罐"]);
    say(jar1l, ["饼干罐 1l", "饼干罐"]);
    say(mooncakeBox, ["月饼盒 4个装"]);
    const d1 = "2026-01-10", d2 = "2026-08-28";
    const jarRight = pack(jar, d1), jarWrong = tenSen(jarRight * 10);
    const terms = { validUntil: "2026-01-31", freeDeliveryAbove: 300, language: "zh" as const };
    threads.PACK = [
      { at: `${d1}T15:02:11`, from: "owner", text: "陈老板，8寸蛋糕盒和底板现在什么价？" },
      { at: `${d1}T15:20:40`, from: "supplier", text: `老板你好，8寸蛋糕盒 一捆 50 个 RM${rm(pack(box8, d1))}，8寸蛋糕底板 一包 50 片 RM${rm(pack(board8, d1))}。`, quotes: [q(box8, d1, pack(box8, d1), { key: "pack-box8", ...terms }), q(board8, d1, pack(board8, d1), { key: "pack-board8", ...terms, variants: ["two-quotes-one-line"] })] },
      { at: `${d1}T15:21:05`, from: "supplier", text: "满 RM300 免运费，价格到 2026年1月31日。" },
      { at: `${d1}T15:22:30`, from: "supplier", text: `饼干罐 500ml 一箱 48 个 RM${rm(jarWrong)}`, quotes: [q(jar, d1, jarWrong, { key: "pack-jar-wrong", ...terms, variants: ["corrected-later"] })] },
      { at: `${d1}T15:24:02`, from: "supplier", text: `不好意思，饼干罐打错了，应该是 RM${rm(jarRight)}`, quotes: [q(jar, d1, jarRight, { key: "pack-jar-right", ...terms, variants: ["correction"], supersedes: "pack-jar-wrong" })] },
      { at: `${d2}T11:11:11`, from: "supplier", text: `月饼盒 4个装 一箱 100 个 RM${rm(pack(mooncakeBox, d2))}，9月20日前有效`, quotes: [q(mooncakeBox, d2, pack(mooncakeBox, d2), { key: "pack-mooncake-box", language: "zh", validUntil: "2026-09-20", variants: ["expiry", "date-without-year"] })] },
    ];
  }

  // Tools importer, Chinese + English (+ Malay), WhatsApp Android.
  {
    const mould = sku((s) => s.role === "tartMould", "tart mould"), press = v("Cookie press"), tin8 = sku((s) => s.role === "tin8", "tin 8");
    say(mould, ["pineapple tart mould", "黄梨挞模"]);
    say(press, ["cookie press", "饼干枪"]);
    say(tin8, ["8inch round tin", "8寸圆模"]);
    const d1 = "2025-12-08", d2 = "2026-11-15";
    const pressEach = Math.round(costOn(press, d1) * 100) / 100;
    threads.TOOLS = [
      { at: `${d1}T10:00:00`, from: "supplier", text: `Boss, pineapple tart mould 黄梨挞模 1 box 12 pcs RM${rm(pack(mould, d1))}, cookie press 饼干枪 RM${rm(pressEach)} each, min 6 pcs`, quotes: [q(mould, d1, pack(mould, d1), { key: "tools-tart-mould", language: "mixed" }), q(press, d1, Math.round(pressEach * press.pack.units * 100) / 100, { key: "tools-cookie-press", language: "mixed", per: "unit", statedPrice: pressEach, minimum: { kind: "pcs", value: 6 }, variants: ["per-unit", "two-quotes-one-line"] })] },
      { at: `${d1}T10:30:00`, from: "owner", text: "ok boss, CNY stock please send before 20 Dec" },
      { at: `${d2}T16:40:00`, from: "supplier", text: `8 inch round tin 一箱 24 个 RM${rm(pack(tin8, d2))}, harga sampai 30/11`, quotes: [q(tin8, d2, pack(tin8, d2), { key: "tools-tin8", language: "mixed", validUntil: "2026-11-30", variants: ["three-languages", "date-without-year"] })] },
    ];
  }

  // Jam maker, Malay, WhatsApp iOS.
  {
    const jamKg = v("Pineapple jam (weighed)"), lotusTub = v("Lotus paste"), lotusKg = v("White lotus paste (weighed)");
    const jamTub = sku((s) => s.role === "jamTub", "pineapple jam tub");
    say(jamKg, ["jem nanas"]);
    say(jamTub, ["jem nanas 500g"]);
    say(lotusTub, ["pes teratai 500g"]);
    say(lotusKg, ["pes teratai putih"]);
    const d1 = "2026-01-02", d2 = "2026-08-20";
    const tub = pack(jamKg, d1);
    const perKgSmall = tenSen((tub / 5) * 1.1);
    threads.JAM = [
      { at: `${d1}T08:05:33`, from: "supplier", text: `Assalamualaikum. Jem nanas 5kg sebekas RM${rm(tub)}, atau RM${rm(perKgSmall)}/kg kalau ambil bawah 5kg`, quotes: [q(jamKg, d1, tub, { key: "jam-tub5", language: "ms" }), q(jamKg, d1, Math.round(perKgSmall * 5 * 100) / 100, { key: "jam-per-kg-small", language: "ms", per: "kg", statedPrice: perKgSmall, minimum: { kind: "kg-below", value: 5 }, variants: ["per-kg", "two-quotes-one-line"] })] },
      { at: `${d1}T08:06:10`, from: "supplier", text: `Pes teratai 500g sekotak 24 RM${rm(pack(lotusTub, d1))}`, quotes: [q(lotusTub, d1, pack(lotusTub, d1), { key: "jam-lotus-tub", language: "ms" })] },
      { at: `${d1}T08:20:00`, from: "owner", text: "Terima kasih kak, nak 3 bekas jem minggu depan" },
      { at: `${d2}T09:15:00`, from: "supplier", text: `Musim kuih bulan, lead time 7 hari ye. Pes teratai putih 5kg RM${rm(pack(lotusKg, d2))}`, quotes: [q(lotusKg, d2, pack(lotusKg, d2), { key: "jam-lotus-kg", language: "ms", variants: ["festival-lead-time"] })] },
    ];
  }

  const files: ChatFile[] = [];
  const quotes: QuoteTruth[] = [];
  for (const supplier of SUPPLIERS) {
    const thread = threads[supplier.code];
    const rendered = render(supplier, thread);
    files.push({ path: rendered.path, text: rendered.text });
    thread.forEach((m, i) => {
      for (const draft of m.quotes ?? []) {
        const { key, supersedes, ...rest } = draft;
        const skuRow = catalogue.find((s) => s.code === draft.sku)!;
        // A price announced for later is compared with the cost from that date on.
        const baseline = costOn(skuRow, draft.validFrom ?? m.at.slice(0, 10));
        quotes.push({
          ...rest,
          id: `quote:${key}`,
          supplier: supplier.name,
          file: rendered.path,
          line: rendered.lines ? rendered.lines[i]! : null,
          messageId: rendered.lines ? null : i + 1,
          quotedOn: m.at.slice(0, 10),
          supersedes: supersedes ? `quote:${supersedes}` : null,
          supersededBy: null,
          baselineUnitCost: baseline,
          overBaseline: Math.round((draft.unitPrice / baseline) * 100) / 100,
        });
      }
    });
  }
  for (const quote of quotes) if (quote.supersedes) quotes.find((x) => x.id === quote.supersedes)!.supersededBy = quote.id;
  return { files, quotes, names };
}

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function render(supplier: Supplier, thread: Msg[]): { path: string; text: string; lines: number[] | null } {
  const name = (m: Msg) => (m.from === "owner" ? OWNER_NAME : supplier.contact);
  if (supplier.chat === "telegram-json") {
    const messages = thread.map((m, i) => ({
      id: i + 1,
      type: "message",
      date: m.at,
      date_unixtime: String(Date.parse(`${m.at}+08:00`) / 1000),
      from: name(m),
      from_id: m.from === "owner" ? "user4100000000" : "user4100000103",
      text: m.text,
      text_entities: [{ type: "plain", text: m.text }],
    }));
    const doc = { name: supplier.contact, type: "personal_chat", id: 4100000103, messages };
    return { path: `chats/telegram-${supplier.name.replace(/\s+/g, "-")}/result.json`, text: JSON.stringify(doc, null, 1) + "\n", lines: null };
  }
  const first = thread[0]!.at;
  const lines: string[] = [];
  const at: number[] = [];
  if (supplier.chat === "whatsapp-ios") {
    lines.push(`[${dmy(first)}, 08:00:00] ${supplier.contact}: ‎Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.`);
    for (const m of thread) {
      lines.push(`[${dmy(m.at)}, ${m.at.slice(11, 19)}] ${name(m)}: ${m.text}`);
      at.push(lines.length);
    }
  } else {
    lines.push(`${dmy(first)}, 08:00 - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them. Tap to learn more.`);
    for (const m of thread) {
      lines.push(`${dmy(m.at)}, ${m.at.slice(11, 16)} - ${name(m)}: ${m.text}`);
      at.push(lines.length);
    }
  }
  return { path: `chats/WhatsApp Chat with ${supplier.name}.txt`, text: lines.join("\n") + "\n", lines: at };
}
