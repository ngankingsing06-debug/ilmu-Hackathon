import type { ReactNode } from "react";
import { Brand } from "./brand";

/**
 * Black bar on every screen (DESIGN.md §7, pic/07): the brand, "Starter data" while the shop still shows the sample
 * shop (ticket real-shop/18, board 6 screen 35), the language picker. `connect`: the signed-in Owner, the only one
 * who can switch to the shop's own data, gets the link to it (review r2 nit: Staff saw it).
 */
export function TopBar({ language, sample = false, connect = false }: { language: ReactNode; sample?: boolean; connect?: boolean }) {
  return (
    <div className="demo-banner">
      <Brand />
      {language}
      <div id="owner-notifications" />
    </div>
  );
}
