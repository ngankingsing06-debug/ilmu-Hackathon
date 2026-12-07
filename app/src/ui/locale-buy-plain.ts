/**
 * The Buy page in plain words, drawn to the user's mockup (2026-12-07: "不要用 replenishment 改成 restock，字改成简单明白点"):
 * Simplified Chinese and Bahasa Melayu. Kept apart from locale.ts so parallel tickets do not edit the same lines.
 */
export const buyPlainStrings: Record<string, [string, string]> = {
  "Review order": ["确认订单", "Semak pesanan"],
  "Buy stock": ["进货", "Beli stok"],
  "Tomorrow's restock plan": ["明天的补货计划", "Pelan isi stok esok"],
  "Seasonal stock": ["节日备货", "Stok musim perayaan"],
  "{festival} stock": ["{festival}备货", "Stok {festival}"],
  "Based on past sales and current trends.": ["按往年销量和最近的走势算。", "Berdasarkan jualan lepas dan trend semasa."],
  "No past sales for {festival}: uses your {factor} for {categories}.": ["没有 {festival} 的往年销量：{categories} 用你设的 {factor}。", "Tiada jualan lepas untuk {festival}: guna {factor} anda untuk {categories}."],
  "No past sales for {festival}. Set an increase in Setup.": ["没有 {festival} 的往年销量。请在设置里填多卖几成。", "Tiada jualan lepas untuk {festival}. Tetapkan kenaikan dalam Tetapan."],
  "Until {date}": ["到 {date}", "Hingga {date}"],
  "View items": ["看商品", "Lihat barang"],
  "Buy for {festival}": ["为{festival}进货", "Beli untuk {festival}"],
  "Buying for {festival}: the list below uses these amounts.": ["正在为{festival}进货：下面的清单用这些数量。", "Membeli untuk {festival}: senarai di bawah guna jumlah ini."],
  "Sales data through {date}. Later dates are forecasts.": ["销售数据到 {date}。之后的日子是预测。", "Data jualan hingga {date}. Tarikh selepas itu ialah ramalan."],
  "Get best prices": ["拿到最好的价格", "Dapatkan harga terbaik"],
  "Stockvia gets quotes and negotiates within your limits.": ["Stockvia 帮你问价，在你定的上限内讲价。", "Stockvia minta sebut harga dan berunding dalam had anda."],
  "1 item needs a price limit": ["1 个商品要定价格上限", "1 barang perlu had harga"],
  "{count} items need price limits": ["{count} 个商品要定价格上限", "{count} barang perlu had harga"],
  "Suggested limit: last price + 10%": ["建议上限：上次价格 + 10%", "Had dicadangkan: harga terakhir + 10%"],
  "Items without a limit are not asked.": ["没有上限的商品不会去问价。", "Barang tanpa had tidak ditanya."],
  "Edit limits": ["改上限", "Ubah had"],
  "Approve limits": ["用建议上限", "Terima had"],
  "Get quotes": ["去问价", "Dapatkan sebut harga"],
  "No orders without your approval.": ["没有你同意，不会下单。", "Tiada pesanan tanpa kelulusan anda."],
  "Review order: {ready} ready · {held} need you · {waiting} waiting": ["确认订单：{ready} 个可下单 · {held} 个等你决定 · {waiting} 个在等回复", "Semak pesanan: {ready} sedia · {held} perlukan anda · {waiting} menunggu"],
  "Monthly plan": ["月度计划", "Pelan bulanan"],
  "What to buy for next month, by Supplier.": ["下个月要买什么，按供应商列出。", "Apa perlu dibeli bulan depan, mengikut Pembekal."],
  "Next: Review order": ["下一步：确认订单", "Seterusnya: Semak pesanan"],
  // Festivals ILMU tracks from the holiday list (festival-tracker).
  "Date may change": ["日期可能会变", "Tarikh mungkin berubah"],
  "Date moved from {date}": ["日期从 {date} 改了", "Tarikh dialih dari {date}"],
  "New on the holiday list": ["公假表上的新节日", "Baharu dalam senarai cuti"],
  "Date is right": ["日期没错", "Tarikh betul"],
};
