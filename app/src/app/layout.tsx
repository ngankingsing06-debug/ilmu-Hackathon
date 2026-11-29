import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { BeaconRefresh } from "../ui/beacon-refresh";
import { DemoBanner } from "../ui/demo-banner";
import { Heartbeat } from "../ui/heartbeat";
import { resetDemo } from "./actions";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "RotiPilot",
  description: "Receiving, stock, bake plan and orders for a small bakery.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "black" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <div className="shell">
          <DemoBanner reset={resetDemo} />
          <BeaconRefresh />
          <Heartbeat />
          {children}
        </div>
      </body>
    </html>
  );
}
