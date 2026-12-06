import { SaveLink as Link } from "./owner/save-link";
import { currentLanguage } from "../app/language";
import { Text } from "./language";
import { translate } from "./locale";
import { Brand } from "./brand";
import { Icon, type IconName } from "./icons";

type Tab = { href: string; label: string; icon: IconName };

const TABS: Record<"staff" | "owner", Tab[]> = {
  staff: [
    { href: "/staff", label: "Today", icon: "home" },
    { href: "/staff/receive", label: "Receive", icon: "scan" },
    { href: "/staff/shelf-check", label: "Shelf check", icon: "check" },
    { href: "/staff/online", label: "Online", icon: "cart" },
  ],
  owner: [
    { href: "/owner", label: "Today", icon: "home" },
    { href: "/owner/receive", label: "Receive", icon: "scan" },
    { href: "/owner/replenishment", label: "Replenishment", icon: "chart" },
    { href: "/owner/orders", label: "Orders", icon: "cart" },
    { href: "/owner/workspace", label: "Manage", icon: "scan" },
  ],
};
const OWNER_TOOLS = [
  { href: "/owner/workspace", label: "Catalog", icon: "box" },
  { href: "/owner/workspace?view=actions", label: "Actions", icon: "excl" },
  { href: "/owner/workspace?view=reports", label: "Reports", icon: "chart" },
  { href: "/owner/workspace?view=integrations", label: "Integrations", icon: "scan" },
  { href: "/owner/workspace?view=connections", label: "Connections", icon: "truck" },
  { href: "/owner/suppliers", label: "Suppliers", icon: "truck" },
  { href: "/owner/staff", label: "Staff", icon: "home" },
  { href: "/owner/setup", label: "Setup", icon: "box" },
  { href: "/owner/shop", label: "Shop page", icon: "cart" },
] as const satisfies readonly Tab[];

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
        <p><Text>{role === "owner" ? "Owner workspace" : "Staff workspace"}</Text></p>
      </div>
      {TABS[role]
        .filter((tab) => ready.includes(tab.href))
        .map((tab) => (
          <Link key={tab.href} href={tab.href} className={`tab${tab.label === "Manage" ? " phone-tool" : ""}`} aria-label={translate(locale, tab.label)} aria-current={tab.href === active.split("?")[0] || (tab.label === "Manage" && OWNER_TOOLS.some((tool) => tool.href === active)) ? "page" : undefined}>
            <Icon name={tab.icon} />
            {tab.label === "Replenishment" ? (
              <><span className="tab-full"><Text>Replenishment</Text></span><span className="tab-short"><Text>Restock</Text></span></>
            ) : <Text>{tab.label}</Text>}
            {(badges[tab.href] ?? 0) > 0 && <span className="tab-badge">{badges[tab.href]}</span>}
          </Link>
        ))}
      {role === "owner" && (
        <>
          <p className="rail-section"><Text>Management</Text></p>
          {OWNER_TOOLS.map((tab) => (
            <Link key={tab.href} href={tab.href} className="tab rail-tool" aria-current={tab.href === active ? "page" : undefined}>
              <Icon name={tab.icon} /><Text>{tab.label}</Text>
            </Link>
          ))}
        </>
      )}
    </nav>
  );
}
