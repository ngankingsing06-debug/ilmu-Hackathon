import type { ReactNode } from "react";
import { Notifications } from "../../ui/owner/notifications";
import "./refinement.css";

export default function OwnerLayout({ children }: { children: ReactNode }) {
  return <>{children}<Notifications /></>;
}
