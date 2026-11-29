"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

export const IDLE_SWITCH_MS = 10 * 60_000;

/**
 * Shared phone (interaction-design §4): after 10 minutes untouched, the next tap first asks who is
 * working, so a decision is never saved under the person who left. That tap does nothing else;
 * after picking a name the person is back on the same screen (a receiving Draft stays saved).
 */
export function IdleSwitch() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (pathname.startsWith("/staff/switch")) return;
    let last = Date.now();
    let swallow = false;
    const onPointer = (e: Event) => {
      const idle = Date.now() - last > IDLE_SWITCH_MS;
      last = Date.now();
      if (!idle) return;
      e.preventDefault();
      e.stopPropagation();
      swallow = true; // the click that follows this tap must not act either
      router.push(`/staff/switch?back=${encodeURIComponent(pathname)}`);
    };
    const onClick = (e: Event) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const onKey = () => {
      last = Date.now();
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [pathname, router]);
  return null;
}
