"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { pendingOwnerSave } from "./use-saves";

export function SaveLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: string }) {
  const router = useRouter();
  return <Link {...props} href={href} onNavigate={(event) => {
    const pending = pendingOwnerSave();
    if (!pending) return;
    event.preventDefault();
    void pending.then((saved) => { if (saved) router.push(href); });
  }} />;
}
