"use client";

import { useState } from "react";

/** "Copy address": for booking a courier in EasyParcel's own app (spec "Staff side"). */
export function CopyText({ text, label, done }: { text: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setCopied(false))}>
      {copied ? done : label}
    </button>
  );
}
