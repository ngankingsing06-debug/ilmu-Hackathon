import { orderMessage, returnMessage, whatsappLink } from "../packages/agent/index";

export function internationalSupplierNumber(value?: string) {
  const number = value?.trim().replace(/^\+/, "").replace(/[\s-]/g, "");
  return number && /^[1-9]\d{7,14}$/.test(number) ? number : undefined;
}

export function supplierWhatsAppHref(contact: string | undefined, message: string) {
  const number = internationalSupplierNumber(contact);
  return number && message.trim() ? whatsappLink(number, message) : undefined;
}

export function prepareSupplierReturnText(input: Parameters<typeof returnMessage>[0]) {
  try {
    const whatsapp = internationalSupplierNumber(input.supplier.whatsapp);
    return whatsapp ? returnMessage({ ...input, supplier: { ...input.supplier, whatsapp } }).text : undefined;
  } catch {
    return undefined;
  }
}

export function prepareSupplierOrderText(input: Parameters<typeof orderMessage>[0]) {
  try {
    const whatsapp = internationalSupplierNumber(input.supplier.whatsapp);
    return whatsapp ? orderMessage({ ...input, supplier: { ...input.supplier, whatsapp } }).text : undefined;
  } catch {
    return undefined;
  }
}
