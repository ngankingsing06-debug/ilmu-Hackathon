"use client";

/** The browser's own print dialog: a printer, or "Save as PDF" on a phone (pic/v3-customer/04, screen 5). */
export function PrintButton({ label }: { label: string }) {
  return <button type="button" className="shop-btn" onClick={() => window.print()}>{label}</button>;
}
