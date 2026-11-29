import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./icons";

/** Screen header (pic/01): optional round back button, title, caption, something at the right. */
export function PageHeader({ title, subtitle, back, right }: { title: string; subtitle?: string; back?: string; right?: ReactNode }) {
  return (
    <header className="header">
      {back && (
        <Link href={back} className="round-btn" aria-label="Back">
          <Icon name="back" />
        </Link>
      )}
      <div>
        <h1 className="title">{title}</h1>
        {subtitle && <p className="caption">{subtitle}</p>}
      </div>
      {right && <div className="right">{right}</div>}
    </header>
  );
}
