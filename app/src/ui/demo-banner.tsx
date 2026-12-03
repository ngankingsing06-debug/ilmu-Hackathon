import type { ReactNode } from "react";
import { Text } from "./language";
import { Brand } from "./brand";

/** Black bar on every demo screen (DESIGN.md §7, pic/07). `reset` is a Server Action. */
export function DemoBanner({ reset, language }: { reset: () => Promise<void>; language: ReactNode }) {
  return (
    <div className="demo-banner">
      <Brand />
      <span className="demo-status" role="status"><Text>Demo store</Text> <span className="demo-detail"><Text>Sample data · hourly reset</Text></span></span>
      {language}
      <div id="owner-notifications" />
      <form action={reset}>
        <button type="submit"><Text>Reset now</Text></button>
      </form>
    </div>
  );
}
