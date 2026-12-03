import type { Page } from "@playwright/test";

/** The e2e server lets a sandbox go after this long alone (playwright.config.ts DEMO_IDLE_SECONDS). */
export const E2E_IDLE_MS = 8_000;

/**
 * Enter the demo as a role, the way a judge would: if every sample bakery is still held by the
 * test that just ended (busy, r7 I-2), wait until those places count as idle and tap again.
 * Tests about the busy screen itself enter without this.
 */
export async function enterAs(page: Page, role: "staff" | "owner"): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto("/legacy");
    await page.getByRole("button", { name: role === "staff" ? "I'm the staff" : "I'm the owner" }).click();
    await page.waitForURL((url) => url.pathname === `/${role}` || url.searchParams.has("busy"));
    if (new URL(page.url()).pathname === `/${role}`) return;
    await page.waitForTimeout(E2E_IDLE_MS + 2_000);
  }
  throw new Error(`Could not enter as ${role}: the demo stayed busy`);
}
