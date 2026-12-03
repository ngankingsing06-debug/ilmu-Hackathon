import { notFound } from "next/navigation";
import type { Viewport } from "next";
import { LanguageProvider } from "../../ui/retail/i18n";
import "../../ui/retail/retail.css";
import "../../ui/retail/operations.css";
import "../../ui/retail/responsive.css";

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export default async function SamplePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const { SampleWorkspace } = await import("../../ui/retail/workspace");
  return <LanguageProvider><SampleWorkspace /></LanguageProvider>;
}
