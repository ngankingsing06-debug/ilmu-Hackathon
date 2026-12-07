import { TabBar } from "./tabbar";

/**
 * What a tap shows at once while the next screen is worked out on the server (UI polish: a page that does not react
 * for a second reads as frozen). The rail stays where it is; the page area shows a quiet skeleton.
 */
export function PageSkeleton({ role, ready }: { role: "owner" | "staff"; ready: string[] }) {
  return (
    <main aria-busy="true">
      <div className="skeleton-page" aria-hidden="true">
        <div className="skeleton title" />
        <div className="skeleton tiles" />
        <div className="skeleton block" />
      </div>
      <TabBar role={role} active="" ready={ready} />
    </main>
  );
}
