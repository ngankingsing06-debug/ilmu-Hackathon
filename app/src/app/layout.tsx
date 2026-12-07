import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { LanguagePicker, LanguageProvider } from "../ui/language";
import { currentLanguage, saveLanguage } from "./language";
import type { ReactNode } from "react";
import { BeaconRefresh } from "../ui/beacon-refresh";
import { TopBar } from "../ui/top-bar";
import { currentRole } from "./session";
import { shopHasSampleData } from "./store";
import "./globals.css";
import "./workspace.css";
import "./manage.css";
import "./quotes.css";
import "./polish.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Stockvia",
  // Configured, not the app/manifest file convention: a file would override /shop's own manifest (shop/layout.tsx).
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Stockvia", statusBarStyle: "default" },
  description: "Receiving, sales, inventory and replenishment for baking ingredients retailers and wholesalers.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "rgb(23, 42, 67)", viewportFit: "cover" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await currentLanguage();
  const sample = await shopHasSampleData();
  // Only the Owner can switch to the shop's own data: nobody else gets the link (review r2 nit).
  const connect = sample && (await currentRole().catch(() => null)) === "owner";
  return (
    <html lang={locale === "zh" ? "zh-Hans" : locale} className={inter.variable}>
      <body>
        <LanguageProvider locale={locale}>
        <div className="shell">
          <TopBar sample={sample} connect={connect} language={<LanguagePicker locale={locale} save={saveLanguage} />} />
          <BeaconRefresh />
          {children}
        </div>
        </LanguageProvider>
      </body>
    </html>
  );
}
