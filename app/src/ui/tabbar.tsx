import { SaveLink as Link } from "./owner/save-link";
import { currentLanguage } from "../app/language";
import { Text } from "./language";
import { translate } from "./locale";
import { Brand } from "./brand";
import { Suspense } from "react";
import { Icon, type IconName } from "./icons";
import { IlmuTrigger } from "./owner/ilmu-assistant";
import { inboxCount } from "../app/owner/inbox-count";

type Tab = { href: string; label: string; icon: IconName; /** "rail": sidebar only. "phone": bottom bar only. */ only?: "rail" | "phone" };

const TABS: Record<"staff" | "owner", Tab[]> = {
  staff: [
    { href: "/staff", label: "Today", icon: "home" },
    { href: "/staff/receive", label: "Receive", icon: "scan" },
    { href: "/staff/shelf-check", label: "Shelf check", icon: "check" },
    { href: "/staff/online", label: "Online", icon: "cart" },
  ],
  // The phone's bottom bar: Today, Restock, Purchases and Manage (the rest of the sidebar, on one page).
  owner: [
    { href: "/owner", label: "Today", icon: "home" },
    { href: "/owner/workspace?view=actions", label: "Inbox", icon: "excl", only: "rail" },
    { href: "/owner/receive", label: "Receive", icon: "scan" },
    { href: "/owner/replenishment", label: "Restock", icon: "restock" },
    { href: "/owner/orders", label: "Orders", icon: "cart" },
    { href: "/owner/workspace", label: "Manage", icon: "grid", only: "phone" },
  ],
};
/** The sidebar's other groups (UI polish 2026-12-07): the shop's own things, then settings. */
const OWNER_GROUPS: readonly (readonly [string, readonly Tab[]])[] = [
  ["Shop", [
    { href: "/owner/workspace", label: "Stock", icon: "box" },
    { href: "/owner/suppliers", label: "Suppliers", icon: "truck" },
    { href: "/owner/workspace?view=reports", label: "Reports", icon: "chart" },
  ]],
  ["Settings", [
    { href: "/owner/staff", label: "Staff", icon: "users" },
    { href: "/owner/workspace?view=connections", label: "Import data", icon: "link" },
    { href: "/owner/setup", label: "Settings", icon: "gear" },
    { href: "/owner/shop", label: "Shop profile", icon: "store" },
  ]],
];
const OWNER_TOOLS: readonly Tab[] = [...OWNER_GROUPS.flatMap(([, tabs]) => [...tabs]), TABS.owner[1]!];
const INBOX = "/owner/workspace?view=actions";

/** The Inbox's pending count, streamed in after the page so it never holds a click back. */
async function InboxBadge() {
  const count = await inboxCount().catch(() => 0);
  return count > 0 ? <span className="tab-badge">{count > 99 ? "99+" : count}</span> : null;
}

/**
 * Bottom tab bar (DESIGN.md §4): Staff 3 tabs, Owner 5. `ready` lists the tabs whose screens
 * exist; the others are left out (review r5: a greyed tab is a dead end that looks unfinished).
 */
export async function TabBar({ role, active, ready, badges = {} }: { role: "staff" | "owner"; active: string; ready: string[]; /** A count beside a tab's name ("Online 3"). */ badges?: Record<string, number> }) {
  const locale = await currentLanguage();
  return (
    <nav className="tabbar" aria-label={translate(locale, "Main")}>
      <div className="rail-brand">
        <Brand />
      </div>
      <p className="rail-section"><Text>{role === "owner" ? "Daily" : "Staff workspace"}</Text></p>
      {TABS[role]
        .filter((tab) => tab.only === "rail" || ready.includes(tab.href))
        .map((tab) => {
          // A rail item is current on its exact address; a bottom-bar item on its path ("Manage" also on the
          // sidebar-only pages it holds on a phone).
          const current = tab.only === "rail" ? tab.href === active
            : tab.href === active.split("?")[0] && active !== INBOX || (tab.only === "phone" && OWNER_TOOLS.some((tool) => tool.href === active));
          return (
            <Link key={tab.href} href={tab.href} data-ilmu={`nav:${tab.href}`} className={`tab${tab.only === "phone" ? " phone-tool" : tab.only === "rail" ? " rail-tool" : ""}`} aria-label={translate(locale, tab.label)} aria-current={current ? "page" : undefined}>
              <Icon name={tab.icon} />
              <Text>{tab.label}</Text>
              {tab.href === INBOX ? <Suspense fallback={null}><InboxBadge /></Suspense>
                : (badges[tab.href] ?? 0) > 0 && <span className="tab-badge">{badges[tab.href]}</span>}
            </Link>
          );
        })}
      {role === "owner" && OWNER_GROUPS.map(([group, tabs]) => (
        <div key={group} className="rail-group">
          <p className="rail-section"><Text>{group}</Text></p>
          {tabs.map((tab) => (
            <Link key={tab.href} href={tab.href} data-ilmu={`nav:${tab.href}`} className="tab rail-tool" aria-current={tab.href === active ? "page" : undefined}>
              <Icon name={tab.icon} /><Text>{tab.label}</Text>
            </Link>
          ))}
          {group === "Shop" && <IlmuTrigger className="tab rail-tool" />}
        </div>
      ))}
    </nav>
  );
}
