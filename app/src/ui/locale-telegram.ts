/**
 * Suppliers on Telegram only (user 2026-12-07; pic/suppliers-telegram/): the words in Simplified Chinese and Bahasa
 * Melayu. Kept apart from locale.ts so parallel work does not edit the same lines; locale.ts spreads it in.
 */
export const telegramStrings: Record<string, [string, string]> = {
  // Suppliers list (01, 02)
  "Stockvia talks to Suppliers on Telegram only. Each Supplier taps their own link once; until then, what you send them waits here.": [
    "Stockvia 只用 Telegram 和供应商联系。每家供应商点一次自己的链接；在那之前，你发给他们的消息先在这里等着。",
    "Stockvia berhubung dengan Pembekal melalui Telegram sahaja. Setiap Pembekal mengetik pautan mereka sekali; sehingga itu, apa yang anda hantar menunggu di sini.",
  ],
  "Telegram is not connected yet: messages to Suppliers wait until it is.": ["Telegram 尚未连接：发给供应商的消息会等到连接后再发。", "Telegram belum disambungkan: mesej kepada Pembekal menunggu sehingga ia disambungkan."],
  "Not on Telegram": ["未接入 Telegram", "Belum di Telegram"],
  "Messages to them wait here until they tap their link, then go out on Telegram by themselves.": ["发给他们的消息先在这里等着，等他们点开链接后，会自动从 Telegram 发出。", "Mesej kepada mereka menunggu di sini sehingga mereka mengetik pautan, kemudian dihantar sendiri di Telegram."],
  "1 message waiting": ["1 条消息等待中", "1 mesej menunggu"],
  "{count} messages waiting": ["{count} 条消息等待中", "{count} mesej menunggu"],
  "Make their Telegram link ›": ["生成对方的 Telegram 链接 ›", "Buat pautan Telegram mereka ›"],
  "Make a new link ›": ["重新生成链接 ›", "Buat pautan baharu ›"],
  "QR code of their Telegram link": ["对方 Telegram 链接的二维码", "Kod QR pautan Telegram mereka"],
  "Share…": ["分享…", "Kongsi…"],
  "Let them scan the code with their phone camera, or send the link any way you like. It works once, only for {supplier}. When they tap it and press Start, they show here as Telegram ✓.": [
    "让对方用手机相机扫二维码，或用任何方式把链接发给对方。链接只能用一次，只给 {supplier}。对方点开并按 Start 后，这里会显示 Telegram ✓。",
    "Biar mereka imbas kod dengan kamera telefon, atau hantar pautan dengan apa-apa cara. Ia berfungsi sekali, hanya untuk {supplier}. Apabila mereka mengetiknya dan tekan Start, mereka dipaparkan di sini sebagai Telegram ✓.",
  ],
  "1 message waits for them.": ["有 1 条消息在等他们。", "1 mesej menunggu mereka."],
  "{count} messages wait for them.": ["有 {count} 条消息在等他们。", "{count} mesej menunggu mereka."],
  // A Supplier's messages (03)
  "{supplier} has not tapped their Telegram link yet. What you send waits here and goes out on Telegram the moment they tap it.": [
    "{supplier} 还没点开 Telegram 链接。你发的消息先在这里等着，对方一点开就会从 Telegram 发出。",
    "{supplier} belum mengetik pautan Telegram mereka. Apa yang anda hantar menunggu di sini dan dihantar di Telegram sebaik sahaja mereka mengetiknya.",
  ],
  "Show their link ›": ["查看对方的链接 ›", "Tunjuk pautan mereka ›"],
  "Waiting: goes out on Telegram when they tap their link": ["等待中：对方点开链接后从 Telegram 发出", "Menunggu: dihantar di Telegram apabila mereka mengetik pautan"],
  "Waiting: it goes out on Telegram when they tap their link.": ["等待中：对方点开链接后会从 Telegram 发出。", "Menunggu: ia dihantar di Telegram apabila mereka mengetik pautan."],
  "Waiting for {supplier} to tap their Telegram link": ["等待 {supplier} 点开 Telegram 链接", "Menunggu {supplier} mengetik pautan Telegram mereka"],
  // Ready to order (04)
  "Waiting for {supplier} to tap their Telegram link. It goes out on Telegram by itself after that, and their reply shows here.": [
    "等待 {supplier} 点开 Telegram 链接。之后会自动从 Telegram 发出，对方的回复会显示在这里。",
    "Menunggu {supplier} mengetik pautan Telegram mereka. Selepas itu ia dihantar sendiri di Telegram, dan balasan mereka dipaparkan di sini.",
  ],
  "Cancel request": ["取消询价", "Batalkan permintaan"],
  "{supplier}: waiting for them to tap their Telegram link": ["{supplier}：等待对方点开 Telegram 链接", "{supplier}: menunggu mereka mengetik pautan Telegram"],
  "Ordered. The order goes out on Telegram when they tap their link.": ["已下单。对方点开链接后，订单会从 Telegram 发出。", "Dipesan. Pesanan dihantar di Telegram apabila mereka mengetik pautan."],
  "Ordered · it goes out on Telegram when they tap their link": ["已下单 · 对方点开链接后从 Telegram 发出", "Dipesan · dihantar di Telegram apabila mereka mengetik pautan"],
  "You said Yes · order {total} · goes out on Telegram when they tap their link": ["你点了“是” · 订单 {total} · 对方点开链接后从 Telegram 发出", "Anda kata Ya · pesanan {total} · dihantar di Telegram apabila mereka mengetik pautan"],
  // Track records and Connections
  "Not on Telegram yet: cannot be allowed": ["尚未接入 Telegram：不能放手", "Belum di Telegram: tidak boleh dibenarkan"],
  "Until then: messages to Suppliers wait here, and none goes on WhatsApp.": ["在此之前：发给供应商的消息在这里等着，不会经 WhatsApp 发出。", "Sehingga itu: mesej kepada Pembekal menunggu di sini, dan tiada yang dihantar di WhatsApp."],
};
