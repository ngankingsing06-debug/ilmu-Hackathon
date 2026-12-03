import type { ReactNode } from "react";
import { Notifications } from "../../ui/owner/notifications";

export default function OwnerLayout({ children }: { children: ReactNode }) {
  return <>{children}<Notifications /></>;
}
