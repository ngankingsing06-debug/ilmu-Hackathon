import type { ReactNode } from "react";
import { Text } from "./language";
import { Brand } from "./brand";

/**
 * Black bar on every screen (DESIGN.md §7, pic/07). `reset` is a Server Action. In the real shop
 * (`demo` false) it says nothing about a demo and has no reset.
 */
export function DemoBanner({ reset, language, demo = true, sample = false }: { reset: () => Promise<void>; language: ReactNode; demo?: boolean; sample?: boolean }) {
  return (
    <div className="demo-banner">
      <Brand />
      {demo && <span className="demo-status" role="status"><Text>Demo store</Text> <span className="demo-detail"><Text>Sample data · hourly reset</Text></span></span>}
      {/* The real shop while it still shows the sample shop (ticket real-shop/18, board 6 screen 35). */}
      {!demo && sample && (
        <span className="demo-status" role="status">
          <Text>Sample data</Text> <a className="demo-detail" href="/owner/setup/connect"><Text>{"Connect your shop's data"}</Text></a>
        </span>
      )}
      {language}
      <div id="owner-notifications" />
      {demo && (
        <form action={reset}>
          <button type="submit"><Text>Reset now</Text></button>
        </form>
      )}
    </div>
  );
}
