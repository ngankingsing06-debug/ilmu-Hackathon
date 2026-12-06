import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { LanguagePicker, LanguageProvider } from "../ui/language";
import { currentLanguage, saveLanguage } from "./language";
import type { ReactNode } from "react";
import { BeaconRefresh } from "../ui/beacon-refresh";
import { DemoBanner } from "../ui/demo-banner";
import { Heartbeat } from "../ui/heartbeat";
import { resetDemo } from "./actions";
import { appMode } from "./mode";
import { shopHasSampleData } from "./store";
import "./globals.css";
import "./workspace.css";
import "./manage.css";
import "./quotes.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Stockvia",
  appleWebApp: { capable: true, title: "Stockvia", statusBarStyle: "default" },
  description: "Receiving, sales, inventory and replenishment for baking ingredients retailers and wholesalers.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "rgb(23, 42, 67)", viewportFit: "cover" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await currentLanguage();
  return (
    <html lang={locale === "zh" ? "zh-Hans" : locale} className={inter.variable}>
      <body>
        <LanguageProvider locale={locale}>
        <div className="shell">
          <DemoBanner reset={resetDemo} demo={appMode(process.env) === "demo"} sample={await shopHasSampleData()} language={<LanguagePicker locale={locale} save={saveLanguage} />} />
          <BeaconRefresh />
          {/* Keeps a demo visitor's sample bakery; the real shop has none to keep (api/heartbeat). */}
          {appMode(process.env) === "demo" && <Heartbeat />}
          {children}
        </div>
        </LanguageProvider>
      </body>
    </html>
  );
}
