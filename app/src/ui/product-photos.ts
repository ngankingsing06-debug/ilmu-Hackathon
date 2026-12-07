// Product images supplied in Product Image/. Match the complete name so brands and pack sizes stay distinct.
const photos = new Map([
  ["Awan Putih Full cream milk powder 500 g", "01_Awan_Putih_Full_cream_milk_powder_500g.webp"],
  ["Bintang Gandum Cake flour 1 kg", "02_Bintang_Gandum_Cake_flour_1kg.webp"],
  ["Bintang Gandum Plain flour 1 kg", "03_Bintang_Gandum_Plain_flour_1kg.webp"],
  ["Bintang Gandum Plain flour 25 kg sack", "04_Bintang_Gandum_Plain_flour_25kg_sack.webp"],
  ["Bintang Gandum Rice flour 500 g", "05_Bintang_Gandum_Rice_flour_500g.webp"],
  ["Bintang Gandum Tapioca starch 500 g", "06_Bintang_Gandum_Tapioca_starch_500g.webp"],
  ["Ceria Baking paper roll 10 m", "07_Ceria_Baking_paper_roll_10m.webp"],
  ["Ceria Cake board round 8-inch", "08_Ceria_Cake_board_round_8inch.webp"],
  ["Ceria Cake box 8-inch", "09_Ceria_Cake_box_8inch.webp"],
  ["Ceria Cookie jar 1 L", "10_Ceria_Cookie_jar_1L.webp"],
  ["Ceria Cookie jar 500 ml", "11_Ceria_Cookie_jar_500ml.webp"],
  ["Ceria Mooncake box 4 pcs", "12_Ceria_Mooncake_box_4pcs.webp"],
  ["Dapur Ayu Cookie press 1 pc", "13_Dapur_Ayu_Cookie_press_1pc.webp"],
  ["Dapur Ayu Kuih bangkit mould 1 pc", "14_Dapur_Ayu_Kuih_bangkit_mould_1pc.webp"],
  ["Dapur Ayu Log cake tin 12-inch", "15_Dapur_Ayu_Log_cake_tin_12inch.webp"],
  ["Dapur Ayu Pineapple tart mould 1 pc", "16_Dapur_Ayu_Pineapple_tart_mould_1pc.webp"],
  ["Dapur Ayu Round cake tin 8-inch", "17_Dapur_Ayu_Round_cake_tin_8inch.webp"],
  ["Kakao Mas Cocoa powder 1 kg", "18_Kakao_Mas_Cocoa_powder_1kg.webp"],
  ["Kakao Mas Cocoa powder 500 g", "19_Kakao_Mas_Cocoa_powder_500g.webp"],
  ["Kakao Mas Dark compound chocolate 1 kg", "20_Kakao_Mas_Dark_compound_chocolate_1kg.webp"],
  ["Kampung Manis Coconut milk UHT 1 L", "21_Kampung_Manis_Coconut_milk_UHT_1L.webp"],
  ["Kebun Raya Roasted peanuts 500 g", "22_Kebun_Raya_Roasted_peanuts_500g.webp"],
  ["Kristal Caster sugar 1 kg", "23_Kristal_Caster_sugar_1kg.webp"],
  ["Lembu Emas Unsalted butter 250 g", "24_Lembu_Emas_Unsalted_butter_250g.webp"],
  ["Mak Teh Lotus paste 500 g tub", "25_Mak_Teh_Lotus_paste_500g_tub.webp"],
  ["Mak Teh Pineapple jam (weighed) per kg", "26_Mak_Teh_Pineapple_jam_weighed_per_kg.webp"],
  ["Mak Teh Pineapple jam 500 g tub", "27_Mak_Teh_Pineapple_jam_500g_tub.webp"],
  ["Mak Teh White lotus paste (weighed) per kg", "28_Mak_Teh_White_lotus_paste_weighed_per_kg.webp"],
  ["Manis Jaya Caster sugar 1 kg", "29_Manis_Jaya_Caster_sugar_1kg.webp"],
  ["Manis Jaya Icing sugar 500 g", "30_Manis_Jaya_Icing_sugar_500g.webp"],
  ["Mawar Bread flour 1 kg", "31_Mawar_Bread_flour_1kg.webp"],
  ["Mawar Cake flour 1 kg", "32_Mawar_Cake_flour_1kg.webp"],
  ["Mawar Corn flour 400 g", "33_Mawar_Corn_flour_400g.webp"],
  ["Susu Sejuk Cream cheese block 1 kg", "34_Susu_Sejuk_Cream_cheese_block_1kg.webp"],
  ["Susu Sejuk Whipping cream 1 L", "35_Susu_Sejuk_Whipping_cream_1L.webp"],
]);

export function productPhoto(name: string): string | undefined {
  const file = photos.get(name.replace(/^SMP-/, ""));
  return file ? `/product-photos/${file}` : undefined;
}
