import { appStore } from "../store";

// The Inbox badge is on every Owner page: counting the alerts each time would slow every click, so the count is
// kept for 30 seconds (UI polish 2026-12-07). It streams in after the page, so it never holds a page back.
let kept: { at: number; count: number } | null = null;
const KEEP_MS = 30_000;

export async function inboxCount(): Promise<number> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.count;
  const store = await appStore();
  const count = (await store.owner().workspace.alerts()).length;
  kept = { at: Date.now(), count };
  return count;
}

