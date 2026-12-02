"use client";
import { MobileNavigation } from "./mobile-navigation";

import { currentLanguage, LanguageSelect, useLanguage } from "./i18n";
import { LiveNotifications, NotificationBell, NotificationPopup } from "./notifications";
import { languages } from "../../retail/languages";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Command, Commands, RetailSession } from "../../retail/contracts";
import { LiveProvider, useRead, useRetail, type LiveContextValue, type Remote } from "../../retail/live-state";
import { createRetailService, RetailApiError } from "../../retail/service";
import { ProductThumb } from "./product-identity";
import { LiveScreen } from "./live-screens";
import { groups, pages, sectionFrom, workflowFor, type WorkspaceSection } from "./navigation";
import { ActionError, Empty, Glyph, Modal, Panel, Tag } from "./view";

function initials(value: string) {
  return value.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

export function LiveWorkspace({ apiPath, development }: { apiPath?: string; development: boolean }) {
  const { t, locale } = useLanguage();
  const service = useMemo(() => createRetailService(apiPath, fetch, () => languages[currentLanguage()].locale), [apiPath]);
  const [session, setSession] = useState<Remote<RetailSession>>({ status: "loading" });
  const [generation, setGeneration] = useState(0);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [location, setLocation] = useState<{ section?: WorkspaceSection; tab?: string }>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const commandLock = useRef(false);
  const retryKeys = useRef(new Map<string, string>());
  const main = useRef<HTMLElement>(null);
  const clear = useCallback(() => setError(""), []);

  const refreshSession = useCallback(() => {
    retryKeys.current = new Map();
    setSession({ status: "loading" });
    setGeneration((value) => value + 1);
  }, []);
  const expireSession = useCallback(() => {
    retryKeys.current = new Map();
    setSearchOpen(false);
    setAccountOpen(false);
    setError("");
    setToast("");
    setSession({ status: "error", error: new RetailApiError(401, "UNAUTHENTICATED", "Your session has expired. Sign in to continue.") });
  }, []);

  useEffect(() => {
    const control = new AbortController();
    void service.session(control.signal).then(
      (data) => { if (!control.signal.aborted) setSession({ status: "ready", data }); },
      (failure: unknown) => { if (!control.signal.aborted) setSession({ status: "error", error: failure instanceof Error ? failure : new Error("Could not load the workspace.") }); },
    );
    return () => control.abort();
  }, [generation, service]);

  useEffect(() => {
    const readLocation = (event?: Event) => {
      if (window.location.hash === "#rp-main") return;
      setLocation(sectionFrom(window.location.hash));
      if (event) {
        window.scrollTo(0, 0);
        main.current?.focus({ preventScroll: true });
      }
    };
    readLocation();
    window.addEventListener("hashchange", readLocation);
    window.addEventListener("popstate", readLocation);
    return () => {
      window.removeEventListener("hashchange", readLocation);
      window.removeEventListener("popstate", readLocation);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 5500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const go = useCallback((path: string) => {
    const hash = `#${path}`;
    if (window.location.hash !== hash) window.history.pushState(null, "", hash);
    setLocation(sectionFrom(hash));
    setSearchOpen(false);
    clear();
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [clear]);

  const identity = session.status === "ready" ? session.data : undefined;
  const current = location.section ?? (identity?.sections.find((section): section is WorkspaceSection => section !== "pos"));
  const allowed = current && identity?.sections.includes(current);
  const submit: LiveContextValue["submit"] = async <C extends Command>(action: C, input: Commands[C], message?: string) => {
    if (!identity || !identity.actions.includes(action) || commandLock.current) return;
    const fingerprint = JSON.stringify([action, input]);
    const keys = retryKeys.current;
    commandLock.current = true;
    setSaving(true);
    setError("");
    let key: string | undefined;
    try {
      key = keys.get(fingerprint) ?? crypto.randomUUID();
      const response = await service.submit(action, input, { csrfToken: identity.csrfToken, key });
      if (keys !== retryKeys.current) return;
      keys.delete(fingerprint);
      if (action === "signOut") refreshSession();
      else if (action !== "draftMessage") setRevision((value) => value + 1);
      if (message) setToast(message);
      return response;
    } catch (failure) {
      if (keys !== retryKeys.current) return;
      const uncertain = !(failure instanceof RetailApiError) || failure.status === 0 || failure.status >= 500;
      if (uncertain && key) keys.set(fingerprint, key);
      else keys.delete(fingerprint);
      if (failure instanceof RetailApiError && failure.status === 401) expireSession();
      else {
        const reasons = failure instanceof RetailApiError ? Object.values(failure.fields) : [];
        setError([failure instanceof Error ? failure.message : "The operation could not be completed.", ...reasons].join(" "));
      }
    } finally {
      commandLock.current = false;
      setSaving(false);
    }
  };

  const workspace = <ActionError.Provider value={{ error, clear }}>
    <div className="rp">
      <a className="rp-skip" href="#rp-main" onClick={(event) => { event.preventDefault(); main.current?.focus(); }}>{t("Skip to content")}</a>
      <aside className="rp-sidebar">
        <a className="rp-brand" href="/" aria-label={t("Stockvia home")}><span className="rp-logo"><Glyph name="stockvia" size={24} /></span><strong>Stockvia</strong></a>
        {identity && <nav aria-label={t("Main navigation")}>{groups.map(({ label, items }) => {
          const visible = items.filter((item) => identity.sections.includes(item));
          return visible.length > 0 && <div className="rp-nav-group" key={label}><p>{t(label)}</p>{visible.map((item) =>
            <a key={item} href={`#${item}`} aria-current={current === item ? "page" : current === "promotions" && allowed && item === "inventory" ? "location" : undefined}
              onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); go(item); }}>
              <Glyph name={pages[item].icon} /><span>{t(pages[item].label)}</span>{current === item && <i aria-hidden="true" />}
            </a>)}</div>;
        })}</nav>}
        <div className="rp-side-bottom">
          {identity && <div className="rp-store"><ProductThumb compact name={identity.workspace.name} src={identity.workspace.logoUrl} /><div><strong>{identity.workspace.name}</strong><span>{identity.workspace.businessType ?? t("Business workspace")}</span></div></div>}
          {identity && <span><span className="rp-online-dot" /> {" " + t("Workspace API connected")}</span>}
          {development && <a className="rp-inline-link" href="/sample">{t("Open development sample")}</a>}
        </div>
      </aside>
      <div className="rp-main-shell">
        <header className="rp-top">
          <div className="rp-breadcrumb">
            <span className="rp-mobile-brand">
              <span className="rp-logo"><Glyph name="stockvia" size={18} /></span>
              <span className="rp-mobile-identity">Stockvia{identity && <small>{identity.workspace.name}</small>}</span>
            </span>
            <span>{current && allowed ? t(workflowFor(current) ?? "Workspace") : t("Workspace")}</span>{current && allowed && <><Glyph name="chevron" size={13} /><strong>{t(pages[current].label)}</strong></>}
          </div>
          <div className="rp-top-controls"><LanguageSelect header /><NotificationBell />{identity && <><button className="rp-global-search" type="button" aria-label={t("Search workspace")} onClick={() => setSearchOpen(true)}><Glyph name="search" size={17} /><span>{t("Search workspace")}</span></button>
            <div className="rp-account rp-desktop-only"><span className="rp-avatar" aria-hidden="true">{initials(identity.user.name)}</span><strong>{identity.user.name}</strong><Tag>{identity.user.role}</Tag></div>
            <button type="button" className="rp-mobile-profile rp-mobile-only" aria-label={t("Account")} aria-haspopup="dialog" onClick={() => setAccountOpen(true)}>{initials(identity.user.name)}</button>
            {identity.actions.includes("signOut") && <button className="rp-btn rp-outline rp-desktop-only" type="button" disabled={saving} onClick={() => { void submit("signOut", {}); }}>{t("Sign out")}</button>}</>}</div>
        </header>
        {identity && accountOpen && <Modal title={t("Account")} onClose={() => setAccountOpen(false)}>
          <div className="rp-stack"><p><strong>{identity.user.name}</strong> <Tag>{identity.user.role}</Tag></p>
            {identity.actions.includes("signOut") && <button className="rp-btn rp-outline" type="button" disabled={saving} onClick={async () => { if (await submit("signOut", {})) setAccountOpen(false); }}>{t("Sign out")}</button>}</div>
        </Modal>}
        <main className="rp-content" id="rp-main" ref={main} tabIndex={-1}>
          <div className="rp-content-inner">
            {session.status === "loading" && <div className="rp-loading" role="status"><span /> {" " + t("Loading workspace…")}</div>}
            {session.status === "error" && <Panel title={session.error instanceof RetailApiError && session.error.status === 401 ? t("Sign in to Stockvia") : t("Retail workspace unavailable")} description={t(session.error.message)}>
              {session.error instanceof RetailApiError && session.error.status === 401
                ? <a className="rp-btn rp-primary" href={service.signInUrl}>{t("Sign in")}</a>
                : <button type="button" className="rp-btn rp-outline" onClick={refreshSession}>{t("Retry connection")}</button>}
            </Panel>}
            {identity && <LiveProvider value={{ service, session: identity, locale, revision, saving, go, onUnauthorized: expireSession, submit }}>
              {error && <p className="rp-inline-error" role="alert">{t(error)}</p>}
              {allowed && current ? <LiveScreen key={current} section={current} tab={location.tab} /> : <Panel title={t("Page unavailable")}><Empty title={identity.sections.length === 0 ? t("Your account has no assigned workspace access") : t("You do not have access to this page")} description={t("Contact your workspace administrator to request access.")} /></Panel>}
              {searchOpen && <WorkspaceSearch close={() => setSearchOpen(false)} />}
            </LiveProvider>}
            {identity && <footer className="rp-content-footer"><span>Stockvia</span><span>{t("Business date") + " "}{identity.workspace.businessDate}</span></footer>}
          </div>
        </main>
      </div>
      {(identity || development) && <MobileNavigation current={allowed ? current : undefined} permitted={(item) => !!identity?.sections.includes(item)} navigate={go} sampleLink={development} />}
      <NotificationPopup />
      <div className="rp-toast-stack" aria-live="polite">{toast && <div className="rp-toast"><Glyph name="check" /><span>{t(toast)}</span></div>}</div>
    </div>
  </ActionError.Provider>;
  return identity ? <LiveNotifications key={JSON.stringify([identity.workspace.id, identity.user.id, identity.user.role])} service={service} session={identity} submit={submit} revision={revision} onUnauthorized={expireSession}>{workspace}</LiveNotifications> : workspace;
}

function WorkspaceSearch({ close }: { close: () => void }) {
  const { t } = useLanguage();
  const { go, session } = useRetail();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const canSearch = session.sections.includes("products");
  const products = useRead("productOptions", { q: query, limit: 8 }, canSearch && query.length > 0);
  const visible = session.sections.filter((item): item is WorkspaceSection => item !== "pos" && t(pages[item].label).toLowerCase().includes(text.trim().toLowerCase()));
  return <Modal title={t("Search workspace")} onClose={close}>
    <form className="rp-toolbar" onSubmit={(event) => { event.preventDefault(); setQuery(text.trim()); }}>
      <label className="rp-field"><span className="rp-sr-only">{t("Search pages, products or SKUs")}</span><input type="search" name="workspace-search" value={text} onChange={(event) => { setText(event.target.value); setQuery(""); }} placeholder={t("Pages, products or SKUs…")} /></label>
      <button type="submit" className="rp-btn rp-outline">{t("Search")}</button>
    </form>
    <div className="rp-search-results">{visible.map((item) => <a key={item} href={`#${item}`} onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); go(item); }}>{t(pages[item].label)}<Glyph name="arrow" size={16} /></a>)}</div>
    {query && canSearch && (products.result.status === "loading" ? <p role="status">{t("Searching products…")}</p> : products.result.status === "error" ? <p role="alert">{t(products.result.error.message)}</p>
      : products.result.data.items.length ? <div className="rp-search-results">{products.result.data.items.map((product) => <a key={product.id} href={`#products/${encodeURIComponent(product.id)}`} onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); go(`products/${encodeURIComponent(product.id)}`); }}>{product.label}<Glyph name="box" /></a>)}</div> : <Empty title={t("No matching products")} />)}
  </Modal>;
}
