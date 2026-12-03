"use client";

import { useLanguage } from "./i18n";
import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "../icons";
import type { DemoState } from "../../retail/development/model";

export type ScreenProps = {
  state: DemoState;
  role: "owner" | "staff";
  commit: (update: (current: DemoState) => DemoState, message?: string) => boolean;
  go: (route: string) => void;
  tab?: string;
};

const existingIcons = new Set<string>(["user", "lock", "right", "info", "check", "x", "excl", "home", "scan", "cart", "chart", "plus", "minus", "clock", "back", "image", "truck"]);
const paths: Record<string, string> = {
  stockvia: "M3 17h4v4H3zM10 13h4v8h-4zM17 8h4v13h-4zM4 11l6-5 4 2 6-5M16 3h4v4",
  tag: "M3 4h8l10 10-7 7L3 10zm4 3h.01",
  dashboard: "M4 4h7v7H4zM15 4h5v7h-5zM4 15h7v5H4zM15 15h5v5h-5z",
  box: "m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10M7 5l10 4",
  inventory: "M4 5h16v4H4zM5 9v10h14V9M9 13h6",
  pos: "M4 5h16v11H4zM8 20h8M12 16v4M7 9h3m4 0h3",
  receipt: "M5 3l2 2 2-2 3 2 3-2 2 2 2-2v18l-2-2-2 2-3-2-3 2-2-2-2 2zM8 9h8m-8 4h8m-8 4h5",
  users: "M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M21 21v-2a4 4 0 0 0-3-4M14 5a4 4 0 0 1 0 7M13 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z",
  sparkle: "M12 2c.8 6.3 3.7 9.2 10 10-6.3.8-9.2 3.7-10 10C11.2 15.7 8.3 12.8 2 12c6.3-.8 9.2-3.7 10-10Z",
  clipboard: "M9 5H5v16h14V5h-4M9 3h6v4H9zM8 12h8m-8 4h6",
  settings: "M5 4v16m7-16v16m7-16v16M2 8h6m1 8h6m1-6h6",
  search: "M15.5 15.5 21 21M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  trend: "m3 17 6-6 4 4 7-8m-5 0h5v5",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20a2 2 0 0 0 4 0",
  alert: "M12 4 2.8 20h18.4ZM12 10v4m0 3h.01",
  calendar: "M4 6h16v14H4zM8 3v5m8-5v5M4 10h16",
  download: "M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5",
  upload: "M12 16V4m-4 4 4-4 4 4M4 16v5h16v-5",
  link: "m10 14 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 6a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1",
  edit: "m4 15 10-10 5 5L9 20H4zm8-8 5 5m-1-9 4 4",
  copy: "M8 8h12v12H8zM16 4H4v12",
  chevdown: "m6 9 6 6 6-6",
  wallet: "M4 6h15v13H4zM4 6l11-3 1 3m2 6h-5v3h5",
  layers: "m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5",
  panel: "M3 5h18v14H3zM8 5v14",
  menu: "M4 6h16M4 12h16M4 18h16",
  filter: "M3 6h18M6 12h12m-9 6h6",
  eye: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
};

export function Glyph({ name, size = 18 }: { name: string; size?: number }) {
  const alias = name === "close" ? "x" : name === "chevron" ? "right" : name;
  if (existingIcons.has(alias)) return <Icon name={alias as IconName} size={size} stroke={1.7} />;
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[alias] ?? paths.info ?? "M12 7v.1m0 4v6"} /></svg>;
}

export function PageHead({ title, description, action, eyebrow }: { title: string; description: string; action?: ReactNode; eyebrow?: string }) {
  return <header className="rp-page-head"><div>{eyebrow && <p className="rp-eyebrow">{eyebrow}</p>}<h1>{title}</h1><p>{description}</p></div>{action && <div className="rp-head-actions">{action}</div>}</header>;
}

export function Panel({ title, description, action, children, className = "" }: { title?: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`rp-panel ${className}`}>{(title || description || action) && <header className="rp-panel-head"><div>{title && <h2>{title}</h2>}{description && <p>{description}</p>}</div>{action}</header>}{children}</section>;
}

export function Tag({ children, tone = "neutral" }: { children: ReactNode; tone?: "green" | "blue" | "amber" | "red" | "neutral" | "violet" }) {
  const { t } = useLanguage();
  return <span className={`rp-tag rp-tag-${tone}`}>{typeof children === "string" ? t(children) : children}</span>;
}

export function Empty({ title, description }: { title: string; description?: string }) {
  return <div className="rp-empty"><span className="rp-tile"><Glyph name="inventory" size={23} /></span><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}

export const ActionError = createContext({ error: "", clear: () => {} });

export function FilePicker({ label, accept, name, disabled, description, onSelect }: {
  label: string;
  accept: string;
  name?: string;
  disabled?: boolean;
  description?: string;
  onSelect: (file: File) => void;
}) {
  const id = useId();
  const { t } = useLanguage();
  return <div className="rp-field">
    <span id={`${id}-label`}>{label}</span>
    <label className="rp-file-picker">
      <input className="rp-sr-only" type="file" name={name} accept={accept} disabled={disabled}
        aria-labelledby={`${id}-label`} aria-describedby={description ? `${id}-hint` : undefined}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onSelect(file);
        }} />
      <span className="rp-btn rp-outline" aria-hidden="true">{t("Choose file")}</span>
    </label>
    {description && <small id={`${id}-hint`}>{description}</small>}
  </div>;
}

export function Modal({ title, description, onClose, children }: { title: string; description?: string; onClose: () => void; children: ReactNode }) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const { error, clear } = useContext(ActionError);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    const viewport = window.visualViewport;
    const resize = () => {
      if (!viewport || !dialog) return;
      dialog.style.setProperty("--rp-visible-height", `${viewport.height}px`);
      dialog.style.setProperty("--rp-visible-bottom", `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    return () => { viewport?.removeEventListener("resize", resize); viewport?.removeEventListener("scroll", resize); dialog?.close(); };
  }, []);
  function close() {
    clear();
    onClose();
  }
  return <dialog className="rp-dialog" ref={ref} aria-labelledby={id} aria-describedby={description ? `${id}-intro` : undefined}
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="rp-dialog-head">
      <div><h2 id={id}>{title}</h2>{description && <p id={`${id}-intro`}>{description}</p>}</div>
      <button type="button" className="rp-icon-btn" aria-label={t("Close dialog")} onClick={close}><Glyph name="close" /></button>
    </header>
    {error && <p role="alert" className="rp-inline-error">{t(error)}</p>}
    {children}
  </dialog>;
}

export function Tabs({ items, value, onChange }: { items: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  const { t } = useLanguage();
  return <div className="rp-tabs" aria-label={t("View options")} role="group">{items.map((item) =>
    <button key={item.id} type="button" aria-pressed={item.id === value} onClick={() => onChange(item.id)}>{t(item.label)}</button>
  )}</div>;
}
