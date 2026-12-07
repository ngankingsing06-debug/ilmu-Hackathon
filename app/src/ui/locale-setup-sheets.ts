/**
 * Setup sheets in plain words (pic/setup-sheets/01, user 2026-12-07): Simplified Chinese and Bahasa Melayu. Kept apart
 * from locale.ts so parallel work does not edit the same lines; locale.ts spreads it in.
 */
export const setupSheetStrings: Record<string, [string, string]> = {
  "Fill in each sheet in Excel or Google Sheets, save it as a CSV file, and upload it here. Do them in this order.": [
    "用 Excel 或 Google Sheets 填好每张表，存成 CSV 文件，再上传到这里。请按顺序上传。",
    "Isi setiap helaian dalam Excel atau Google Sheets, simpan sebagai fail CSV, dan muat naik di sini. Buat ikut susunan ini.",
  ],
  "Items you reorder": ["要补货的商品", "Barang yang anda pesan semula"],
  "Today's count": ["今天的盘点", "Kiraan hari ini"],
  "Who you buy from: their name, phone number, how many days they take to deliver, and how often you order.": [
    "你向谁进货：名字、电话、几天送到、多久订一次。",
    "Dari siapa anda membeli: nama, nombor telefon, berapa hari untuk hantar, dan kekerapan anda memesan.",
  ],
  "Each item you buy in: who sells it, and how many come in one pack.": [
    "你进的每样货：谁卖给你，一包有几个。",
    "Setiap barang yang anda beli: siapa menjualnya, dan berapa banyak dalam satu pek.",
  ],
  "How many of each item are on your shelf now, and the expiry date if it has one.": [
    "每样货架上现在有多少，有保质期的写上到期日。",
    "Berapa banyak setiap barang di rak sekarang, dan tarikh luput jika ada.",
  ],
  "Download the template": ["下载模板", "Muat turun templat"],
  "Track stock from": ["从哪天开始记库存", "Rekod stok bermula"],
  "Day you counted": ["盘点的日期", "Hari anda mengira"],
  "Drag the file here, or": ["把文件拖到这里，或", "Seret fail ke sini, atau"],
  "Choose file": ["选择文件", "Pilih fail"],
  "Choose another": ["换一个文件", "Pilih yang lain"],
  "CSV file (.csv), up to 4 MB": ["CSV 文件（.csv），最大 4 MB", "Fail CSV (.csv), sehingga 4 MB"],
  "Read sheet": ["读取表格", "Baca helaian"],
  "What goes in each column?": ["每一列要填什么？", "Apa yang diisi dalam setiap lajur?"],
  // Suppliers columns
  "The Supplier's name": ["供应商的名字", "Nama Pembekal"],
  "Their phone number, like 60123456789": ["他们的电话号码，例如 60123456789", "Nombor telefon mereka, contohnya 60123456789"],
  "Their Telegram username, like @kedaiborong (leave empty if none)": ["他们的 Telegram 用户名，例如 @kedaiborong（没有就留空）", "Nama pengguna Telegram mereka, contohnya @kedaiborong (biarkan kosong jika tiada)"],
  "Days from your order to delivery": ["下单后几天送到", "Hari dari pesanan hingga penghantaran"],
  "How often you order, in days (7 = once a week)": ["多久订一次，用天数写（7 = 每周一次）", "Kekerapan anda memesan, dalam hari (7 = seminggu sekali)"],
  "yes if they deliver to you, no if you collect": ["送货上门写 yes，自己去拿写 no", "yes jika mereka menghantar, no jika anda ambil sendiri"],
  // Items columns
  "The item's name, exactly as on your POS": ["商品名，要和收银机上的一模一样", "Nama barang, sama seperti dalam POS anda"],
  "kg, l or pcs": ["kg、l 或 pcs", "kg, l atau pcs"],
  "The smallest amount you buy at once, in that unit": ["一次最少买多少，用上面的单位", "Jumlah paling sedikit yang anda beli sekali, dalam unit itu"],
  "Who you buy it from (the name on the Suppliers sheet)": ["向谁买（和供应商表上的名字一样）", "Dari siapa anda membelinya (nama dalam helaian Pembekal)"],
  "What the Supplier calls it in chats; put | between several": ["供应商在聊天里怎么叫它；有几个叫法就用 | 隔开", "Apa Pembekal panggil barang itu dalam chat; letak | antara beberapa nama"],
  "Their code for it (can be empty)": ["供应商的货号（可以空着）", "Kod mereka untuknya (boleh kosong)"],
  "How many come in one pack of theirs": ["他们一包里有几个", "Berapa banyak dalam satu pek mereka"],
  "What the pack is, like carton 12 × 1 kg": ["包装是什么，例如 carton 12 × 1 kg", "Jenis pek, contohnya carton 12 × 1 kg"],
  "yes if you have a fixed price with them": ["和他们有固定价格就写 yes", "yes jika anda ada harga tetap dengan mereka"],
  "yes if it has an expiry date": ["有保质期就写 yes", "yes jika ada tarikh luput"],
  "How many days it keeps (can be empty)": ["能放几天（可以空着）", "Berapa hari ia tahan (boleh kosong)"],
  "How many to always keep spare (can be empty)": ["平时要多留几个备用（可以空着）", "Berapa banyak untuk sentiasa disimpan lebih (boleh kosong)"],
  // Count columns
  "The item's name, as on the items sheet": ["商品名，和商品表上的一样", "Nama barang, seperti dalam helaian barang"],
  "How many are on the shelf": ["货架上有几个", "Berapa banyak di rak"],
  "The expiry date, like 2027-04-19 (can be empty)": ["到期日，例如 2027-04-19（可以空着）", "Tarikh luput, contohnya 2027-04-19 (boleh kosong)"],
  // Results
  "Choose the CSV file first.": ["请先选择 CSV 文件。", "Pilih fail CSV dahulu."],
  "That is an Excel file. In Excel choose File › Save As › CSV UTF-8 (in Google Sheets: File › Download › CSV), then choose the .csv file here.": [
    "这是 Excel 文件。在 Excel 里选 文件 › 另存为 › CSV UTF-8（Google Sheets：文件 › 下载 › CSV），再在这里选那个 .csv 文件。",
    "Ini fail Excel. Dalam Excel pilih Fail › Simpan Sebagai › CSV UTF-8 (Google Sheets: Fail › Muat turun › CSV), kemudian pilih fail .csv di sini.",
  ],
  "Saved: {added} new Suppliers, {updated} updated.": ["已保存：新增 {added} 家供应商，更新 {updated} 家。", "Disimpan: {added} Pembekal baharu, {updated} dikemas kini."],
  "Saved: {linked} items to reorder, {supplierItems} Supplier packs.": ["已保存：{linked} 样要补货的商品，{supplierItems} 种供应商包装。", "Disimpan: {linked} barang untuk dipesan semula, {supplierItems} pek Pembekal."],
  "Saved: the count of {items} items.": ["已保存：{items} 样商品的盘点。", "Disimpan: kiraan {items} barang."],
  // Pairs bought together, one row per pair (pic/pairs/01)
  "Pair": ["组合", "Pasangan"],
  "Last 4 weeks": ["最近 4 周", "4 minggu terakhir"],
  "Stable": ["稳定", "Stabil"],
  "New": ["新出现", "Baharu"],
  "Watch": ["观察中", "Perhati"],
  "and": ["和", "dan"],
  "Receipts with both": ["两样都有的单据", "Resit dengan kedua-duanya"],
  "Receipts with the first": ["有第一样的单据", "Resit dengan yang pertama"],
  "{both} of {with} receipts with {from} also have {to}": ["有 {from} 的 {with} 张单据里，{both} 张也有 {to}", "{both} daripada {with} resit dengan {from} juga ada {to}"],
  "Share: of the receipts with the left item, how many also have the right one. Across the shop: how often the right item is bought anyway. Last 4 weeks: receipts with both lately. Lift: how many times more often than chance.": [
    "比例：买了左边那样的单据里，有多少也买了右边那样。全店：右边那样平时本来就有多少人买。最近 4 周：最近两样一起买的单据数。提升度：比碰巧一起买多了几倍。",
    "Bahagian: daripada resit dengan barang kiri, berapa banyak juga ada barang kanan. Seluruh kedai: berapa kerap barang kanan dibeli juga. 4 minggu terakhir: resit dengan kedua-duanya kebelakangan ini. Lif: berapa kali lebih kerap daripada kebetulan.",
  ],
};
