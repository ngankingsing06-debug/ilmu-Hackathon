/**
 * Words added by the fixes after the build review, round 1 (over-delivery held for the Owner, default limits,
 * the code reader without ILMU, the Buy list's unpriced items): Simplified Chinese and Bahasa Melayu.
 * Kept apart from locale.ts so the fixes do not edit its lines; locale.ts spreads it in.
 * [The Malay and Chinese need a native read before the page goes live, as ticket 11's do.]
 */
export const reviewFixStrings: Record<string, [string, string]> = {
  // ---- over-delivery (order page)
  "{item}: {extra} more than you ordered arrived": ["{item}：到货比订购多 {extra}", "{item}: {extra} lebih daripada pesanan anda tiba"],
  "Not in stock and not paid until you decide. Payment waits.": ["在你决定前不入库、不付款。付款先等待。", "Tidak masuk stok dan tidak dibayar sehingga anda memutuskan. Bayaran menunggu."],
  "Keep at the agreed price": ["按约定价格留下", "Simpan pada harga dipersetujui"],
  "Keep": ["留下", "Simpan"],
  "Send back": ["退回", "Hantar balik"],
  "Keep: {extra} × {price} = {amount} more": ["留下：{extra} × {price}，多付 {amount}", "Simpan: {extra} × {price} = {amount} lagi"],
  "Not on the order, so there is no agreed price: settle it with {supplier} if you keep it.": ["不在订单上，没有约定价格：如果留下，请与 {supplier} 商定。", "Tiada dalam pesanan, jadi tiada harga dipersetujui: selesaikan dengan {supplier} jika anda menyimpannya."],
  "Booked in. More arrived than you ordered: keep it or send it back, then payment follows.": ["已入库。到货比订购多：先决定留下或退回，然后才付款。", "Sudah direkod. Lebih banyak tiba daripada pesanan: simpan atau hantar balik, kemudian bayaran menyusul."],
  "Kept. Billplz is paying RM {due}.": ["已留下。Billplz 正在支付 RM {due}。", "Disimpan. Billplz sedang membayar RM {due}."],
  "Kept. Decide the other extra items, then payment follows.": ["已留下。请决定其他多出的货品，然后才付款。", "Disimpan. Putuskan barang lebihan yang lain, kemudian bayaran menyusul."],
  "Kept. RM {due} is due.": ["已留下。应付 RM {due}。", "Disimpan. RM {due} perlu dibayar."],
  "Sending it back. Billplz is paying RM {due}.": ["将退回。Billplz 正在支付 RM {due}。", "Dihantar balik. Billplz sedang membayar RM {due}."],
  "Sending it back. Decide the other extra items, then payment follows.": ["将退回。请决定其他多出的货品，然后才付款。", "Dihantar balik. Putuskan barang lebihan yang lain, kemudian bayaran menyusul."],
  "Sending it back: a Return claim was drafted. RM {due} is due.": ["将退回：已起草退货申请。应付 RM {due}。", "Dihantar balik: tuntutan pemulangan telah dideraf. RM {due} perlu dibayar."],
  // ---- default limits (Your limits, What to buy)
  "1 item has a suggested limit: its last price + 10%.": ["1 件商品有建议上限：上次价格 + 10%。", "1 barang ada had cadangan: harga terakhirnya + 10%."],
  "{count} items have a suggested limit: their last price + 10%.": ["{count} 件商品有建议上限：上次价格 + 10%。", "{count} barang ada had cadangan: harga terakhirnya + 10%."],
  "Confirm all ({count})": ["全部确认（{count}）", "Sahkan semua ({count})"],
  "No price on record, so no suggestion: {items}. Type these limits, or import a chat or price list.": ["没有价格记录，所以没有建议：{items}。请手动输入上限，或导入聊天记录或价目表。", "Tiada harga direkod, jadi tiada cadangan: {items}. Taip had ini, atau import sembang atau senarai harga."],
  "suggested: last price {price} + 10%, not saved yet": ["建议：上次价格 {price} + 10%，尚未保存", "cadangan: harga terakhir {price} + 10%, belum disimpan"],
  "1 item has no limit yet, so it is not asked. Its suggested limit is its last price + 10%.": ["1 件商品还没有上限，所以不会询价。建议上限是上次价格 + 10%。", "1 barang belum ada had, jadi tidak ditanya. Had cadangannya ialah harga terakhir + 10%."],
  "{count} items have no limit yet, so they are not asked. Their suggested limits are their last price + 10%.": ["{count} 件商品还没有上限，所以不会询价。建议上限是上次价格 + 10%。", "{count} barang belum ada had, jadi tidak ditanya. Had cadangannya ialah harga terakhir + 10%."],
  "Confirm suggested limits": ["确认建议上限", "Sahkan had cadangan"],
  "See or change the limits": ["查看或修改上限", "Lihat atau ubah had"],
  "1 limit confirmed.": ["已确认 1 个上限。", "1 had disahkan."],
  "{count} limits confirmed.": ["已确认 {count} 个上限。", "{count} had disahkan."],
  "No price on record, so no limit: {items}": ["没有价格记录，所以没有上限：{items}", "Tiada harga direkod, jadi tiada had: {items}"],
  // ---- the Buy list's total
  "{amount} + 1 item without a price": ["{amount} + 1 件没有价格的商品", "{amount} + 1 barang tanpa harga"],
  "{amount} + {count} items without a price": ["{amount} + {count} 件没有价格的商品", "{amount} + {count} barang tanpa harga"],
  "No price on record for {items}: ask the Supplier, or import a chat or price list.": ["{items} 没有价格记录：请询问供应商，或导入聊天记录或价目表。", "Tiada harga direkod untuk {items}: tanya Pembekal, atau import sembang atau senarai harga."],
  // ---- replies read without ILMU
  "ILMU is not connected: Stockvia reads replies with its own reader, from the names each Supplier uses. The first reply it reads from a Supplier waits for you to check; anything it cannot read waits for you to type.": [
    "ILMU 未连接：Stockvia 用自己的读取器，按每个供应商使用的名称读取回复。它读到的每个供应商的第一条回复会等你检查；读不懂的内容等你输入。",
    "ILMU belum disambung: Stockvia membaca balasan dengan pembacanya sendiri, berdasarkan nama yang digunakan setiap Pembekal. Balasan pertama yang dibaca daripada setiap Pembekal menunggu semakan anda; apa-apa yang tidak dapat dibaca menunggu anda menaipnya.",
  ],
  "{item}: {price} read by Stockvia's own reader from their first reply. Check it, then decide.": ["{item}：Stockvia 的读取器从对方第一条回复读到 {price}。请检查后再决定。", "{item}: {price} dibaca oleh pembaca Stockvia daripada balasan pertama mereka. Semak, kemudian putuskan."],
  // ---- one Supplier
  "{time} · asked 1 Supplier for {items}": ["{time} · 向 1 家供应商询价：{items}", "{time} · bertanya 1 pembekal untuk {items}"],
  "Asked 1 Supplier. Replies are read as they come in.": ["已向 1 家供应商询价。回复一到就会读取。", "Bertanya 1 pembekal. Balasan dibaca sebaik sahaja tiba."],
  // ---- the sample shop's page
  "This is a sample shop: you can look around, but orders open once the shop's own data is in.": ["这是示例商店：可以浏览，但要等商店自己的数据导入后才接受订单。", "Ini kedai contoh: anda boleh melihat-lihat, tetapi pesanan dibuka setelah data kedai sendiri dimasukkan."],
};
