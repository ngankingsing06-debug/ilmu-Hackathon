/**
 * Words added by the negotiation fixes after the build review, round 2 (a held quote is never a dead end, the
 * reader's holds in the Owner's language, the "asked" note, the 12-hour reminder): Simplified Chinese and Bahasa
 * Melayu. Kept apart from locale.ts so these fixes do not edit its lines; locale.ts spreads it in.
 * [The Malay and Chinese need a native read before the page goes live, as ticket 11's do.]
 */
export const negotiationFixStrings: Record<string, [string, string]> = {
  // ---- holds found in the Supplier's words (Ready to order, conversation notes)
  "{item}: their price depends on the quantity ({words}). Check it is the price for your order.": [
    "{item}：他们的价格要看数量（{words}）。请确认这是你这张订单的价格。",
    "{item}: harga mereka bergantung pada kuantiti ({words}). Pastikan ini harga untuk pesanan anda.",
  ],
  "{item}: their price depends on the quantity. Check it is the price for your order.": [
    "{item}：他们的价格要看数量。请确认这是你这张订单的价格。",
    "{item}: harga mereka bergantung pada kuantiti. Pastikan ini harga untuk pesanan anda.",
  ],
  "{item}: the pack in their reply does not match your list ({words}). Check the price per unit.": [
    "{item}：他们回复里的包装和你的清单对不上（{words}）。请核对每件的价格。",
    "{item}: pek dalam balasan mereka tidak sepadan dengan senarai anda ({words}). Semak harga seunit.",
  ],
  "{item}: the pack in their reply does not match your list. Check the price per unit.": [
    "{item}：他们回复里的包装和你的清单对不上。请核对每件的价格。",
    "{item}: pek dalam balasan mereka tidak sepadan dengan senarai anda. Semak harga seunit.",
  ],
  "{item}: their reply does not say if {price} includes SST. Ordering at this price confirms it for their later replies.": [
    "{item}：他们的回复没说 {price} 是否含 SST。按这个价格下单，就算确认了，他们以后的回复不再因此暂停。",
    "{item}: balasan mereka tidak menyatakan sama ada {price} termasuk SST. Pesan pada harga ini mengesahkannya untuk balasan mereka seterusnya.",
  ],
  "{item}: their reply does not say if the price includes SST. Ordering at this price confirms it for their later replies.": [
    "{item}：他们的回复没说价格是否含 SST。按这个价格下单，就算确认了，他们以后的回复不再因此暂停。",
    "{item}: balasan mereka tidak menyatakan sama ada harga termasuk SST. Pesan pada harga ini mengesahkannya untuk balasan mereka seterusnya.",
  ],
  "{item}: ILMU read {model}, Stockvia's own reader {code}. Check their reply.": [
    "{item}：ILMU 读到 {model}，Stockvia 自己的读取器读到 {code}。请看他们的回复。",
    "{item}: ILMU membaca {model}, pembaca Stockvia sendiri {code}. Semak balasan mereka.",
  ],
  "{item}: Stockvia's own reader read {code}, ILMU found no price. Check their reply.": [
    "{item}：Stockvia 自己的读取器读到 {code}，ILMU 没找到价格。请看他们的回复。",
    "{item}: pembaca Stockvia sendiri membaca {code}, ILMU tidak menjumpai harga. Semak balasan mereka.",
  ],
  // ---- the held card's form
  "Save and decide": ["保存并决定", "Simpan dan putuskan"],
  "Check the prices and the arrival day, change what is wrong, then save. Stockvia decides from them: if a rule still holds it, you can order at these prices.": [
    "核对价格和到货日期，改掉不对的，再保存。Stockvia 会据此决定：如果仍有规则把它留给你，你可以按这些价格下单。",
    "Semak harga dan tarikh tiba, betulkan yang salah, kemudian simpan. Stockvia membuat keputusan daripadanya: jika masih ada peraturan yang menahannya, anda boleh pesan pada harga ini.",
  ],
  // ---- conversation notes
  "{time} · asked them to quote {items}": ["{time} · 向他们询价：{items}", "{time} · minta sebut harga mereka untuk {items}"],
  "{time} · asked them to quote {items} · 1 other Supplier was asked too": [
    "{time} · 向他们询价：{items} · 另外 1 家供应商也收到了询价",
    "{time} · minta sebut harga mereka untuk {items} · 1 pembekal lain turut ditanya",
  ],
  "{time} · asked them to quote {items} · {count} other Suppliers were asked too": [
    "{time} · 向他们询价：{items} · 另外 {count} 家供应商也收到了询价",
    "{time} · minta sebut harga mereka untuk {items} · {count} pembekal lain turut ditanya",
  ],
  "{time} · no reply for 12 hours → reminded them once": ["{time} · 12 小时没回复 → 已提醒他们一次", "{time} · tiada balasan selama 12 jam → diingatkan sekali"],
  // ---- chat import: a tier price
  "Only for {tier}: history, not the baseline": ["只限 {tier}：记入历史，不作基准价", "Hanya untuk {tier}: disimpan sebagai sejarah, bukan harga asas"],
};
