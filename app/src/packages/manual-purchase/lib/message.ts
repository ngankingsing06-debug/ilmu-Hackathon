import type { MessageLanguage } from "../../agent/index.js";
import type { ManualPurchase } from "./types.js";

const rm = (value: number) => `RM ${value.toFixed(2)}`;
const count = (value: number) => String(Math.round(value * 1000) / 1000);

const WORDS = {
  en: {
    hello: (supplier: string) => `Hello ${supplier},`,
    intro: (shop: string) => `${shop} would like to order:`,
    cases: (n: string, size: string, unit: string, price: string) => `${n} case(s) of ${size} ${unit}, ${price} per case`,
    units: (n: string, unit: string, price: string) => `${n} ${unit}, ${price} per ${unit}`,
    total: (amount: string) => `Total: ${amount}`,
    arrival: (day: string | null) => `Delivery: ${day ?? "to be confirmed"}`,
    transport: { supplier_delivers: "Transport: you deliver", self_pickup: "Transport: we collect", lalamove: "Transport: Lalamove", other: "Transport: to be agreed" },
    payment: { bank_transfer: "Payment: bank transfer", cash_on_delivery: "Payment: cash on delivery", credit_terms: "Payment: credit terms", ewallet: "Payment: e-wallet", other: "Payment: to be agreed" },
    note: (text: string) => `Note: ${text}`,
    confirm: "Please confirm the order. Thank you.",
  },
  ms: {
    hello: (supplier: string) => `Salam ${supplier},`,
    intro: (shop: string) => `${shop} ingin membuat pesanan:`,
    cases: (n: string, size: string, unit: string, price: string) => `${n} kotak (${size} ${unit} sekotak), ${price} sekotak`,
    units: (n: string, unit: string, price: string) => `${n} ${unit}, ${price} se${unit}`,
    total: (amount: string) => `Jumlah: ${amount}`,
    arrival: (day: string | null) => `Penghantaran: ${day ?? "akan disahkan"}`,
    transport: { supplier_delivers: "Pengangkutan: pihak anda hantar", self_pickup: "Pengangkutan: kami ambil sendiri", lalamove: "Pengangkutan: Lalamove", other: "Pengangkutan: akan dipersetujui" },
    payment: { bank_transfer: "Bayaran: pindahan bank", cash_on_delivery: "Bayaran: tunai semasa penghantaran", credit_terms: "Bayaran: terma kredit", ewallet: "Bayaran: e-dompet", other: "Bayaran: akan dipersetujui" },
    note: (text: string) => `Nota: ${text}`,
    confirm: "Sila sahkan pesanan ini. Terima kasih.",
  },
  zh: {
    hello: (supplier: string) => `${supplier} 你好，`,
    intro: (shop: string) => `${shop} 想订以下货品：`,
    cases: (n: string, size: string, unit: string, price: string) => `${n} 箱（每箱 ${size} ${unit}），每箱 ${price}`,
    units: (n: string, unit: string, price: string) => `${n} ${unit}，每 ${unit} ${price}`,
    total: (amount: string) => `总额：${amount}`,
    arrival: (day: string | null) => `到货日：${day ?? "待确认"}`,
    transport: { supplier_delivers: "运输：贵方送货", self_pickup: "运输：我们自取", lalamove: "运输：Lalamove", other: "运输：待商定" },
    payment: { bank_transfer: "付款：银行转账", cash_on_delivery: "付款：货到付现", credit_terms: "付款：账期", ewallet: "付款：电子钱包", other: "付款：待商定" },
    note: (text: string) => `备注：${text}`,
    confirm: "请确认这张订单，谢谢。",
  },
} as const;

/** The order as the Supplier reads it on Telegram: every line as the Owner typed it, the total, and what is agreed so far. */
export function manualOrderMessage(purchase: ManualPurchase, shop: string, language: MessageLanguage): string {
  const w = WORDS[language];
  const rows = purchase.lines.map((line) => `- ${line.item}: ${line.enteredAs === "case"
    ? w.cases(count(line.quantity), count(line.caseSize), line.unit, rm(line.price))
    : w.units(count(line.quantity), line.unit, rm(line.price))} = ${rm(line.amount)}`);
  return [
    w.hello(purchase.supplier),
    w.intro(shop),
    rows.join("\n"),
    [w.total(rm(purchase.total)), w.arrival(purchase.expectedOn), purchase.transport ? w.transport[purchase.transport] : null, purchase.payment ? w.payment[purchase.payment] : null]
      .filter(Boolean).join("\n"),
    ...(purchase.note ? [w.note(purchase.note)] : []),
    w.confirm,
  ].join("\n\n");
}
