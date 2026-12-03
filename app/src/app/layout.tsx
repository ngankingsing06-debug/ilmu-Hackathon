import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stockvia | Retail operations",
  description: "Inventory intelligence, marketing and procurement for independent retailers.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "rgb(244 245 247)" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
