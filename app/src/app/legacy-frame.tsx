import type { ReactNode } from "react";
import { BeaconRefresh } from "../ui/beacon-refresh";
import { DemoBanner } from "../ui/demo-banner";
import { Heartbeat } from "../ui/heartbeat";
import { resetDemo } from "./actions";

export function LegacyFrame({ children }: { children: ReactNode }) {
  return <div className="shell">
    <DemoBanner reset={resetDemo} />
    <BeaconRefresh />
    <Heartbeat />
    {children}
  </div>;
}
