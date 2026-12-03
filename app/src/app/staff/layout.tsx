import type { ReactNode } from "react";
import { IdleSwitch } from "../../ui/idle-switch";
import { LegacyFrame } from "../legacy-frame";

export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <LegacyFrame>
      {children}
      <IdleSwitch />
    </LegacyFrame>
  );
}
