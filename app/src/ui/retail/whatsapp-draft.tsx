"use client";

import { internationalSupplierNumber, supplierWhatsAppHref } from "../../retail/supplier-draft";
import { useLanguage } from "./i18n";

export function WhatsAppDraftLink({ phone, message }: { phone?: string; message: string }) {
  const { t } = useLanguage();
  const href = supplierWhatsAppHref(phone, message);
  if (!href) return null;
  return <div className="rp-stack">
    <p className="rp-muted">{t("Verify the recipient {0}. WhatsApp opens a draft for you to review and send.", [`+${internationalSupplierNumber(phone)}`])}</p>
    <div><a className="rp-btn rp-outline" href={href} target="_blank" rel="noopener noreferrer">{t("Open draft in WhatsApp")}</a></div>
  </div>;
}
