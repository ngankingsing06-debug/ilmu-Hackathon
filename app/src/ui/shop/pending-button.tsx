"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/**
 * A form's submit button that cannot be sent twice (review 2026-12-07 r2: a double tap on "Add" added two): disabled
 * while its form is on its way. Must sit inside the <form>.
 */
export function PendingButton({ className, disabled = false, children }: { className: string; disabled?: boolean; children: ReactNode }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={disabled || pending} aria-busy={pending || undefined}>{children}</button>;
}
