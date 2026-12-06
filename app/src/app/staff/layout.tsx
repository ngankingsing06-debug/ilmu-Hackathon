import type { ReactNode } from "react";
import { IdleSwitch } from "../../ui/idle-switch";
import { currentRole } from "../session";

export default async function StaffLayout({ children }: { children: ReactNode }) {
  // The Owner serving at the counter opens the Online tab too (ticket real-shop/11): the "who is working?"
  // switch is for a phone Staff share, not for the Owner's own.
  const staff = (await currentRole()) !== "owner";
  return (
    <>
      {children}
      {staff && <IdleSwitch />}
    </>
  );
}
