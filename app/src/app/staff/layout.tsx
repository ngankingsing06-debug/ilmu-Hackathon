import type { ReactNode } from "react";
import { IdleSwitch } from "../../ui/idle-switch";

export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <IdleSwitch />
    </>
  );
}
