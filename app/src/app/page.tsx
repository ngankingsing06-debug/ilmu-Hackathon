import type { Viewport } from "next";
import { LiveWorkspace } from "../ui/retail/live-workspace";
import { LanguageProvider } from "../ui/retail/i18n";
import "../ui/retail/retail.css";
import "../ui/retail/operations.css";
import "../ui/retail/responsive.css";

export const dynamic = "force-dynamic";
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function RetailPage() {
  return <LanguageProvider><LiveWorkspace apiPath={process.env.RETAIL_API_BASE_PATH} development={process.env.NODE_ENV === "development"} /></LanguageProvider>;
}
