import type { ReactNode } from "react";
import { ForegroundBeacon } from "../../ui/foreground-beacon";
import { Notifications } from "../../ui/owner/notifications";
import "./refinement.css";

export default function OwnerLayout({ children }: { children: ReactNode }) {
  return <>{children}<Notifications /><ForegroundBeacon /></>;
}
