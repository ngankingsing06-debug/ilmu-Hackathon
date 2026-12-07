/**
 * Words added by the fixes after the build review, round 3 (a Supplier who writes again after the offer was
 * agreed, or after the order): Simplified Chinese and Bahasa Melayu. Kept apart from locale.ts; it spreads it in.
 * [The Malay and Chinese need a native read before the page goes live, as ticket 11's do.]
 */
export const buildR3Strings: Record<string, [string, string]> = {
  "{supplier} wrote again after this order was ready. Read their message, then decide.": [
    "{supplier} 在这张订单备好后又发了消息。先看他们的消息，再决定。",
    "{supplier} menulis lagi selepas pesanan ini sedia. Baca mesej mereka, kemudian buat keputusan.",
  ],
  "Supplier message": ["供应商消息", "Mesej pembekal"],
  "Read their message": ["查看他们的消息", "Baca mesej mereka"],
  "They wrote after your order. Read it: a change may need you.": [
    "下单后他们又发了消息。请看一下：有变动可能需要你处理。",
    "Mereka menulis selepas pesanan anda. Bacalah: perubahan mungkin memerlukan anda.",
  ],
  "Wrote after your order": ["下单后又发了消息", "Menulis selepas pesanan anda"],
  "Next · Ready to order": ["下一步 · 可以下单", "Seterusnya · Sedia untuk dipesan"],
  "In the shop, orders go out from Ready to order after your Yes": ["在店里，订单在你按 Yes 之后从「可以下单」发出", "Di kedai, pesanan dihantar dari Sedia untuk dipesan selepas anda tekan Ya"],
};
