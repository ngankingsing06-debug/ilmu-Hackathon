"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "./i18n";
import { groups, mobileWorkspaceQuery, pages, type WorkspaceSection } from "./navigation";
import { Glyph, Modal } from "./view";

const shortcuts = [
  ["dashboard", "Overview"], ["inventory", "Inventory"], ["purchasing", "Purchasing"], ["orders", "Orders"],
] as const;

export function MobileNavigation({ current, permitted, navigate, sampleLink = false }: {
  current?: WorkspaceSection; permitted: (section: WorkspaceSection) => boolean; navigate: (section: WorkspaceSection) => void; sampleLink?: boolean;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const query = window.matchMedia(mobileWorkspaceQuery);
    const closeOnDesktop = () => { if (!query.matches) setOpen(false); };
    query.addEventListener("change", closeOnDesktop);
    return () => query.removeEventListener("change", closeOnDesktop);
  }, [open]);
  const active = current === "promotions" ? "inventory" : current;
  const visible = shortcuts.filter(([id]) => permitted(id));
  const directory = groups.map(({ label, items }) => ({ label, items: items.filter((item) => permitted(item) && !visible.some(([id]) => id === item)) }))
    .filter(({ items }) => items.length);
  const link = (id: WorkspaceSection, label = pages[id].label) => <a key={id} href={`#${id}`} aria-current={active === id ? (current === id ? "page" : "location") : undefined}
    onClick={(event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault(); setOpen(false); navigate(id);
    }}><Glyph name={pages[id].icon} size={19} /><span>{t(label)}</span></a>;
  return <div className="rp-mobile-only">
    <nav className="rp-mobile-nav" aria-label={t("Mobile navigation")}>
      {visible.map(([section, label]) => link(section, label))}
      {(directory.length > 0 || sampleLink) && <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Glyph name="menu" size={19} /><span>{t("More")}</span>
      </button>}
    </nav>
    {open && <Modal title={t("Workspace navigation")} onClose={() => setOpen(false)}>
      <nav className="rp-mobile-directory" aria-label={t("Workspace navigation")}>
        {directory.map(({ label, items }) => <section key={label}><h3>{t(label)}</h3><div>{items.map((id) => link(id))}</div></section>)}
        {sampleLink && <a className="rp-inline-link" href="/sample">{t("Open development sample")}</a>}
      </nav>
    </Modal>}
  </div>;
}
