import Link from "next/link";
import { Icon, type IconName } from "./icons";

type Tab = { href: string; label: string; icon: IconName };

const TABS: Record<"staff" | "owner", Tab[]> = {
  staff: [
    { href: "/staff", label: "Today", icon: "home" },
    { href: "/staff/receive", label: "Receive", icon: "scan" },
    { href: "/staff/bake-plan", label: "Bake plan", icon: "bread" },
  ],
  owner: [
    { href: "/owner", label: "Today", icon: "home" },
    { href: "/owner/receive", label: "Receive", icon: "scan" },
    { href: "/owner/bake-plan", label: "Bake plan", icon: "bread" },
    { href: "/owner/orders", label: "Orders", icon: "cart" },
    { href: "/owner/insights", label: "Insights", icon: "chart" },
  ],
};

/**
 * Bottom tab bar (DESIGN.md §4): Staff 3 tabs, Owner 5. `ready` lists the tabs whose screens
 * exist; the others are left out (review r5: a greyed tab is a dead end that looks unfinished).
 */
export function TabBar({ role, active, ready }: { role: "staff" | "owner"; active: string; ready: string[] }) {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS[role]
        .filter((tab) => ready.includes(tab.href))
        .map((tab) => (
          <Link key={tab.href} href={tab.href} className="tab" aria-current={tab.href === active ? "page" : undefined}>
            <Icon name={tab.icon} />
            {tab.label}
          </Link>
        ))}
    </nav>
  );
}
