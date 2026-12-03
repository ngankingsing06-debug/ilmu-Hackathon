import { SaveLink as Link } from "./owner/save-link";
import type { ReactNode } from "react";
import { Text } from "./language";
import { Icon } from "./icons";

/** Screen header (pic/01): optional round back button, title, caption, something at the right. */
export function PageHeader({ title, subtitle, back, right }: { title: string; subtitle?: string; back?: string; right?: ReactNode }) {
  return (
    <header className="header">
      {back && (
        <Link href={back} className="round-btn">
          <Icon name="back" />
          <span className="visually-hidden"><Text>Back</Text></span>
        </Link>
      )}
      <div>
        <h1 className="title"><Text>{title}</Text></h1>
        {subtitle && <p className="caption"><Text>{subtitle}</Text></p>}
      </div>
      {right && <div className="right">{right}</div>}
    </header>
  );
}
