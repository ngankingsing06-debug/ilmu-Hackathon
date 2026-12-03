"use client";
import { MobileNavigation } from "./mobile-navigation";

import { LanguageSelect, useLanguage } from "./i18n";
import { sampleFeedback } from "./sample-feedback";
import { NotificationBell, NotificationPopup } from "./notifications";
import { SampleNotifications } from "./notifications-sample";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentType, type MouseEvent } from "react";
import { Dashboard } from "./dashboard";
import { groups, pages, sectionFrom, workflowFor } from "./navigation";
import { createDemoState, DEMO_TODAY, type DemoState } from "../../retail/development/model";
import { sampleShop } from "../../retail/development/seed";
import { ActionError, Empty, Glyph, Modal, Tag, type ScreenProps } from "./view";

const Products = lazy(() => import("./operations").then((module) => ({ default: module.Products })));
const Inventory = lazy(() => import("./operations").then((module) => ({ default: module.Inventory })));
const Sales = lazy(() => import("./operations").then((module) => ({ default: module.Sales })));
const Suppliers = lazy(() => import("./operations").then((module) => ({ default: module.Suppliers })));
const Insights = lazy(() => import("./decisions").then((module) => ({ default: module.Insights })));
const Purchasing = lazy(() => import("./decisions").then((module) => ({ default: module.Purchasing })));
const Orders = lazy(() => import("./decisions").then((module) => ({ default: module.Orders })));
const Promotions = lazy(() => import("./promotions-sample").then((module) => ({ default: module.PromotionsSample })));
const Reports = lazy(() => import("./management").then((module) => ({ default: module.Reports })));
const Settings = lazy(() => import("./management").then((module) => ({ default: module.Settings })));

const routes = {
  dashboard: { screen: Dashboard },
  products: { screen: Products, staff: true },
  inventory: { screen: Inventory, staff: true },
  sales: { screen: Sales, staff: true },
  insights: { screen: Insights },
  purchasing: { screen: Purchasing },
  suppliers: { screen: Suppliers },
  orders: { screen: Orders, staff: true },
  promotions: { screen: Promotions },
  reports: { screen: Reports },
  settings: { screen: Settings },
} satisfies Record<string, { screen: ComponentType<ScreenProps>; staff?: boolean }>;

type Route = keyof typeof routes;

function routeFrom(hash: string) {
  const { section, tab } = sectionFrom(hash);
  return { route: section ?? "dashboard", tab };
}

function canOpen(route: Route, role: ScreenProps["role"]) {
  const entry = routes[route];
  return role === "owner" || route === "dashboard" || ("staff" in entry && entry.staff === true);
}

export function SampleWorkspace() {
  const { t, locale } = useLanguage();
  const [state, setState] = useState(createDemoState);
  const stateRef = useRef(state);
  const [role, setRole] = useState<ScreenProps["role"]>("owner");
  const [ready, setReady] = useState(false);
  const [location, setLocation] = useState({ route: "dashboard" as Route, tab: undefined as string | undefined });
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const clear = useCallback(() => setError(""), []);

  useEffect(() => {
    const fromHash = (event?: Event) => {
      if (window.location.hash === "#rp-main") return;
      setLocation(routeFrom(window.location.hash));
      if (event) {
        window.scrollTo(0, 0);
        main.current?.focus({ preventScroll: true });
      }
    };
    const searchShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setSearchOpen(true);
    };
    fromHash();
    setReady(true);
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("popstate", fromHash);
    window.addEventListener("keydown", searchShortcut);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener("popstate", fromHash);
      window.removeEventListener("keydown", searchShortcut);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const go = useCallback((path: string) => {
    const hash = `#${path.replace(/^\/?#?\/?/, "")}`;
    if (window.location.hash !== hash) window.history.pushState(null, "", hash);
    setLocation(routeFrom(hash));
    clear();
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [clear]);

  const commit: ScreenProps["commit"] = useCallback((update, message) => {
    clear();
    let next: DemoState;
    try {
      next = update(stateRef.current);
    } catch (failure) {
      const text = failure instanceof Error ? failure.message : "The change could not be saved. Try again.";
      setError(text);
      setToast({ text, error: true });
      return false;
    }
    stateRef.current = next;
    setState(next);
    if (message) setToast({ text: message });
    return true;
  }, [clear]);

  const active = canOpen(location.route, role) ? location.route : "dashboard";
  const activeTab = active === location.route ? location.tab : undefined;
  const CurrentScreen = routes[active].screen;
  const profile = state.users.find((user) => user.active && user.role === (role === "owner" ? "Owner" : "Staff"));
  const initials = profile?.name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase() || (role === "owner" ? "O" : "S");

  function switchRole(next: ScreenProps["role"]) {
    setRole(next);
    if (!canOpen(active, next)) go("dashboard");
    setToast({ text: next === "owner" ? "Owner view active" : "Staff view active" });
  }

  function follow(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    go(path);
    setSearchOpen(false);
  }

  const pagesFound = (Object.keys(routes) as Route[]).filter((route) => canOpen(route, role) && t(pages[route].label).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 7);
  const productsFound = query.trim() ? state.products.filter((product) =>
    `${product.name} ${product.sku} ${product.barcode}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 5) : [];

  return <SampleNotifications state={state} role={role === "owner" ? "Owner" : "Staff"}><ActionError.Provider value={{ error: sampleFeedback(t, error), clear }}>
    <div className="rp">
      <a className="rp-skip" href="#rp-main" onClick={(event) => { event.preventDefault(); main.current?.focus(); }}>{t("Skip to content")}</a>
      <aside className="rp-sidebar">
        <a href="#dashboard" className="rp-brand" onClick={(event) => follow(event, "dashboard")} aria-label={t("Stockvia Overview")}>
          <span className="rp-logo"><Glyph name="stockvia" size={24} /></span>
          <strong>Stockvia</strong>
        </a>
        <nav aria-label={t("Main navigation")}>
          {groups.map(({ label, items }) => {
            const visible = items.filter((item) => canOpen(item, role));
            if (!visible.length) return null;
            return <div className="rp-nav-group" key={label}>
              <p>{t(label)}</p>
              {visible.map((item) => <a key={item} href={`#${item}`} onClick={(event) => follow(event, item)} aria-current={active === item ? "page" : active === "promotions" && item === "inventory" ? "location" : undefined}>
                <Glyph name={pages[item].icon} size={18} /><span>{t(pages[item].label)}</span>{active === item && <i aria-hidden="true" />}
              </a>)}
            </div>;
          })}
        </nav>
        <div className="rp-side-bottom">
          <div className="rp-store" title={t("Development sample. Changes reset on reload.")}><span className="rp-store-mark" aria-hidden="true">{sampleShop.initials}</span><div><strong>{sampleShop.name}</strong><span>{t("Development sample")}</span></div></div>
        </div>
      </aside>
      <div className="rp-main-shell">
        <header className="rp-top">
          <div className="rp-breadcrumb">
            <span className="rp-mobile-brand"><span className="rp-logo"><Glyph name="stockvia" size={18} /></span>Stockvia <Tag tone="blue">{t("Demo data")}</Tag></span>
            <span>{t(workflowFor(active) ?? "Workspace")}</span><Glyph name="chevron" size={13} /><strong>{t(pages[active].label)}</strong>
          </div>
          <div className="rp-top-controls"><LanguageSelect header /><NotificationBell />
            <button className="rp-global-search" type="button" aria-label={t("Search workspace")} onClick={() => { setQuery(""); setSearchOpen(true); }}><Glyph name="search" size={17} /><span>{t("Search workspace")}</span><kbd>Ctrl K</kbd></button>
            <span className="rp-desktop-only"><Tag tone="blue">{t("Demo data")}</Tag></span>
            <div className="rp-account">
              <span className="rp-avatar" aria-hidden="true">{initials}</span>
              <label><span className="rp-sr-only">{t("Demo role")}</span><span className="rp-mobile-profile-icon" aria-hidden="true">{initials}</span><select title={t(role === "owner" ? "Owner" : "Staff")} value={role} onChange={(event) => switchRole(event.target.value === "staff" ? "staff" : "owner")}><option value="owner">{t("Owner")}</option><option value="staff">{t("Staff")}</option></select></label>
            </div>
          </div>
        </header>
        <main className="rp-content" id="rp-main" tabIndex={-1} ref={main}>
          <div className="rp-content-inner">
            {ready ? <Suspense fallback={<PanelLoading />}>
              <CurrentScreen key={active} state={state} role={role} commit={commit} go={go} tab={activeTab} />
            </Suspense> : <PanelLoading />}
            <footer className="rp-content-footer"><span>Stockvia · {t("Development sample")}</span><span>{t("Sample business date:") + " "}{new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${DEMO_TODAY}T00:00:00Z`))}</span></footer>
          </div>
        </main>
      </div>
      <MobileNavigation current={active} permitted={(item) => canOpen(item, role)} navigate={go} />
      <NotificationPopup />
      <div className="rp-toast-stack" aria-live="polite">
        {toast && <div className={`rp-toast ${toast.error ? "rp-toast-error" : ""}`}>
          <Glyph name={toast.error ? "alert" : "check"} /><span>{sampleFeedback(t, toast.text)}</span>
          <button type="button" className="rp-icon-btn" aria-label={t("Dismiss notification")} onClick={() => setToast(null)}><Glyph name="close" size={16} /></button>
        </div>}
      </div>
      {searchOpen && <Modal title={t("Search workspace")} onClose={() => setSearchOpen(false)}>
        <div className="rp-stack">
          <label className="rp-field"><span className="rp-sr-only">{t("Search pages or products")}</span><input name="workspace-search" type="search" autoFocus autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search pages, products or SKUs…")} /></label>
          {pagesFound.length > 0 && <div className="rp-search-results"><strong>{t("Pages")}</strong>{pagesFound.map((item) =>
            <a key={item} href={`#${item}`} onClick={(event) => follow(event, item)}><Glyph name={pages[item].icon} />{t(pages[item].label)}<Glyph name="arrow" size={16} /></a>)}</div>}
          {productsFound.length > 0 && <div className="rp-search-results"><strong>{t("Products")}</strong>{productsFound.map((product) =>
            <a key={product.id} href={`#products/${product.id}`} onClick={(event) => follow(event, `products/${product.id}`)}><Glyph name="box" />{product.name}<small>{product.sku}</small></a>)}</div>}
          {!pagesFound.length && !productsFound.length && <Empty title={t("No matching pages or products")} description={t("Try a shorter search or a product SKU.")} />}
        </div>
      </Modal>}
    </div>
  </ActionError.Provider></SampleNotifications>;
}

function PanelLoading() {
  const { t } = useLanguage();
  return <div className="rp-loading" role="status"><span aria-hidden="true" /> {" " + t("Loading workspace…")}</div>;
}
