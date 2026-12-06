import type { ReactNode } from "react";
import { ForegroundBeacon } from "../../ui/foreground-beacon";
import { Notifications } from "../../ui/owner/notifications";

export default function OwnerLayout({ children }: { children: ReactNode }) {
  return <>{children}<Notifications /><ForegroundBeacon /></>;
}
