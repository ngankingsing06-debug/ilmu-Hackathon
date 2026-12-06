import type { ShopInfo } from "../../packages/customer-shop/index";

/**
 * The privacy notice and the terms, written out in Malay, English and Chinese (PDPA section 7(3) asks for the
 * notice in the national language and English; spec "Personal data", "Seller disclosures"). Plain text built
 * from the shop's own details; each language is shown in full, whatever the reader's language, so nobody
 * depends on a switch to read the notice.
 */
export interface Notice {
  lang: "ms" | "en" | "zh-Hans";
  title: string;
  sections: { heading: string; lines: string[] }[];
}

const who = (info: ShopInfo, fallback: string) => {
  const name = info.businessName || fallback;
  return [name, info.registrationNumber && `(SSM ${info.registrationNumber})`, info.address, info.phone].filter(Boolean).join(", ");
};

/**
 * With online payment on (ticket real-shop/12): who else receives what, for a carrier delivery paid online (spec
 * "Personal data": the notice adds HitPay, EasyParcel and the courier, Lalamove and the address lookup).
 */
const ONLINE: Record<Notice["lang"], { heading: string; lines: string[] }> = {
  ms: { heading: "Jika anda membayar dalam talian dan memilih Lalamove atau kurier", lines: [
    "HitPay (pemproses bayaran) menerima jumlah dan nombor pesanan. Anda memasukkan butiran bayaran di halaman HitPay, bukan di laman kami; kami tidak menyimpannya.",
    "Lalamove menerima nama, telefon dan alamat penghantaran anda untuk menghantar pesanan. Untuk kurier, kedai menempah melalui EasyParcel dan kurier yang dipilih menerima nama, telefon dan alamat anda.",
    "Alamat jalan dan poskod anda (bukan nama atau telefon) dihantar kepada perkhidmatan carian alamat untuk mencari lokasi bagi harga Lalamove; lokasi itu disimpan paling lama 30 hari.",
  ] },
  en: { heading: "If you pay online and choose Lalamove or a courier", lines: [
    "HitPay (the payment processor) receives the amount and the order number. You enter your payment details on HitPay's page, not on ours; we never keep them.",
    "Lalamove receives your name, phone and delivery address to deliver the order. For a courier, the shop books it through EasyParcel and the chosen courier receives your name, phone and address.",
    "Your street address and postcode (not your name or phone) go to an address lookup service to find the point for a Lalamove price; the point is kept 30 days at most.",
  ] },
  "zh-Hans": { heading: "如果您网上付款并选择 Lalamove 或快递", lines: [
    "HitPay（付款处理商）会收到金额和订单号码。付款资料在 HitPay 的页面填写，不在本网站；我们不会保存。",
    "Lalamove 会收到您的姓名、电话和送货地址以便送货。选择快递时，本店通过 EasyParcel 预约，所选快递会收到您的姓名、电话和地址。",
    "您的街道地址和邮编（不含姓名或电话）会发给地址查询服务，用来找出位置以计算 Lalamove 价格；位置最多保存 30 天。",
  ] },
};

export function privacyNotice(info: ShopInfo, fallback: string): Notice[] {
  const notices = basePrivacyNotice(info, fallback);
  if (!info.onlinePaymentLive) return notices;
  return notices.map((n) => ({ ...n, sections: [...n.sections.slice(0, 2), ONLINE[n.lang], ...n.sections.slice(2)] }));
}

function basePrivacyNotice(info: ShopInfo, fallback: string): Notice[] {
  const shop = who(info, fallback);
  const phone = info.phone || "—";
  return [
    {
      lang: "ms", title: "Notis privasi",
      sections: [
        { heading: "Siapa kami", lines: [`${shop}. Kami ialah pengguna data bagi data peribadi anda di bawah Akta Perlindungan Data Peribadi 2010.`] },
        { heading: "Apa yang kami simpan dan sebabnya", lines: ["Nama dan nombor telefon anda, dan alamat penghantaran jika anda memilih penghantaran kedai. Ia digunakan hanya untuk menyediakan pesanan ini: menyimpan barang untuk anda, menghubungi anda tentang pesanan, dan menghantarnya.", "Kami tidak menyimpan butiran kad, bank atau e-dompet. Anda membayar sendiri di kaunter atau di pintu.", "Tiada pemasaran dan tiada perkongsian dengan pihak lain. Penghantaran dibuat oleh kakitangan kedai sendiri."] },
        { heading: "Berapa lama", lines: ["Data anda dipadam 30 hari selepas pesanan selesai (diambil, dihantar atau dibatalkan). Sandaran yang disulitkan mungkin menyimpannya sehingga 14 hari lagi. Barisan pesanan kekal tanpa nama anda, untuk kiraan stok."] },
        { heading: "Di mana ia disimpan", lines: ["Data disimpan dengan Supabase di Singapura dan laman ini dihoskan oleh Vercel. Pemindahan ke luar Malaysia ini perlu untuk melaksanakan pesanan anda."] },
        { heading: "Hak anda", lines: [`Anda boleh meminta untuk melihat atau membetulkan data anda, atau memadamnya lebih awal: hubungi kedai di ${phone}.`, "Memberi data ini adalah sukarela, tetapi tanpanya kami tidak dapat menerima pesanan dalam talian; anda masih boleh membeli di kedai."] },
      ],
    },
    {
      lang: "en", title: "Privacy notice",
      sections: [
        { heading: "Who we are", lines: [`${shop}. We are the data user for your personal data under the Personal Data Protection Act 2010.`] },
        { heading: "What we keep and why", lines: ["Your name and phone number, and your delivery address if you choose the shop's delivery. They are used only to fulfil this order: to hold the items for you, to contact you about the order, and to deliver it.", "We keep no card, bank or e-wallet details. You pay in person at the counter or at the door.", "No marketing and no sharing with anyone else. Delivery is done by the shop's own staff."] },
        { heading: "How long", lines: ["Your data is deleted 30 days after the order is done (collected, delivered or cancelled). Encrypted backups may keep it up to 14 days longer. The order lines stay without your name, for stock counts."] },
        { heading: "Where it is stored", lines: ["The data is stored with Supabase in Singapore and this page is served through Vercel. This transfer outside Malaysia is needed to perform your order."] },
        { heading: "Your rights", lines: [`You may ask to see or correct your data, or to have it deleted earlier: call the shop on ${phone}.`, "Giving this data is voluntary, but without it we cannot take an online order; you can still buy in the shop."] },
      ],
    },
    {
      lang: "zh-Hans", title: "隐私声明",
      sections: [
        { heading: "我们是谁", lines: [`${shop}。根据《2010 年个人资料保护法》，我们是您个人资料的资料使用者。`] },
        { heading: "我们保存什么、为什么", lines: ["您的姓名和电话号码；如果选择本店送货，还有送货地址。这些资料只用于完成这张订单：为您留货、就订单联系您、送货上门。", "我们不保存任何银行卡、银行或电子钱包资料。您在柜台或收货时当面付款。", "不用于营销，也不与任何第三方分享。送货由本店员工完成。"] },
        { heading: "保存多久", lines: ["订单结束（已取货、已送达或已取消）30 天后，您的资料会被删除。加密备份可能多保留最多 14 天。订单的商品行会保留，但不带您的姓名，用于库存统计。"] },
        { heading: "保存在哪里", lines: ["资料保存在 Supabase 位于新加坡的服务器，本页面通过 Vercel 提供。为了履行您的订单，需要将资料传到马来西亚境外。"] },
        { heading: "您的权利", lines: [`您可以要求查看、更正资料，或提前删除：请致电本店 ${phone}。`, "提供这些资料出于自愿，但没有它们我们无法接受网上订单；您仍然可以到店购买。"] },
      ],
    },
  ];
}

export function shopTerms(info: ShopInfo, fallback: string, areas: string, fees: string): Notice[] {
  const shop = who(info, fallback);
  const door = Boolean(areas);
  return [
    {
      lang: "en", title: "Terms, delivery and refunds",
      sections: [
        { heading: "The seller", lines: [shop] },
        { heading: "Prices and payment", lines: ["Prices are in Malaysian ringgit and include all charges. Nothing is paid on this page: you pay at the counter when you collect (cash, DuitNow or card), or at the door for the shop's own delivery (cash, or DuitNow to the shop's own QR)."] },
        { heading: "Pickup", lines: ["A pickup order is held until the closing time shown on your order page. If it is not collected by then it is released automatically and nothing is owed. Bring your order number and pickup code."] },
        { heading: "Delivery", lines: door ? [`The shop's own delivery goes only to: ${areas}. Fee: ${fees}. Delivery times are the slots offered at checkout. A first delivery to a phone number may be confirmed by one call. If nobody is home the items go back to the shop and the order is cancelled.`] : ["The shop does not deliver yet: orders are for pickup."] },
        { heading: "Refunds and returns", lines: ["If an item is faulty or not what you ordered, bring it back with your order number within 7 days for an exchange or a refund. Cash is refunded in cash; DuitNow payments are refunded by bank transfer to your account. Opened food items cannot be returned unless faulty."] },
        { heading: "Your order", lines: ["Your order page is the acknowledgement of your order. An item can sell out at the counter before Staff set it aside; your order page then says which item is short, and you may cancel at no cost."] },
      ],
    },
    {
      lang: "ms", title: "Terma, penghantaran dan bayaran balik",
      sections: [
        { heading: "Penjual", lines: [shop] },
        { heading: "Harga dan bayaran", lines: ["Harga dalam ringgit Malaysia dan termasuk semua caj. Tiada bayaran dibuat di laman ini: anda membayar di kaunter semasa mengambil (tunai, DuitNow atau kad), atau di pintu untuk penghantaran kedai (tunai, atau DuitNow ke kod QR kedai)."] },
        { heading: "Ambil sendiri", lines: ["Pesanan ambil sendiri disimpan hingga waktu tutup yang tertera di halaman pesanan anda. Jika tidak diambil, ia dilepaskan secara automatik dan tiada apa-apa perlu dibayar. Bawa nombor pesanan dan kod ambilan anda."] },
        { heading: "Penghantaran", lines: door ? [`Penghantaran kedai hanya ke: ${areas}. Caj: ${fees}. Waktu penghantaran ialah slot yang ditawarkan semasa membuat pesanan. Penghantaran pertama ke sesuatu nombor telefon mungkin disahkan dengan satu panggilan. Jika tiada orang di rumah, barang dibawa balik ke kedai dan pesanan dibatalkan.`] : ["Kedai belum membuat penghantaran: pesanan adalah untuk ambil sendiri."] },
        { heading: "Bayaran balik dan pemulangan", lines: ["Jika barang rosak atau bukan seperti yang dipesan, bawa ia bersama nombor pesanan dalam masa 7 hari untuk ditukar atau dibayar balik. Tunai dibayar balik secara tunai; bayaran DuitNow dibayar balik melalui pindahan bank ke akaun anda. Barang makanan yang telah dibuka tidak boleh dipulangkan kecuali rosak."] },
        { heading: "Pesanan anda", lines: ["Halaman pesanan anda ialah pengesahan pesanan. Sesuatu barang mungkin habis dijual di kaunter sebelum kakitangan mengasingkannya; halaman pesanan anda akan menyatakan barang yang kurang, dan anda boleh membatalkan tanpa sebarang kos."] },
      ],
    },
    {
      lang: "zh-Hans", title: "条款、送货与退款",
      sections: [
        { heading: "卖方", lines: [shop] },
        { heading: "价格与付款", lines: ["价格以马来西亚令吉计，已包含所有费用。本页面不收款：到店自取时在柜台付款（现金、DuitNow 或刷卡），本店送货则在收货时付款（现金，或用 DuitNow 扫本店自己的二维码）。"] },
        { heading: "到店自取", lines: ["自取订单会保留到订单页面上显示的打烊时间。到时未取会自动释放，无须付任何费用。请带上订单号和取货码。"] },
        { heading: "送货", lines: door ? [`本店送货只送到：${areas}。费用：${fees}。送货时间为下单时提供的时段。首次送货到某个电话号码时，本店可能先打一通电话确认。如果无人在家，货品会带回店里，订单取消。`] : ["本店暂不送货：订单仅限到店自取。"] },
        { heading: "退款与退货", lines: ["如果货品有瑕疵或与订单不符，请在 7 天内带上订单号到店更换或退款。现金付款退现金；DuitNow 付款以银行转账退到您的账户。已开封的食品除非有瑕疵，否则不能退货。"] },
        { heading: "您的订单", lines: ["订单页面就是订单确认。在员工把货留出来之前，货品有可能先在柜台卖完；届时订单页面会写明缺哪一样，您可以免费取消。"] },
      ],
    },
  ];
}
