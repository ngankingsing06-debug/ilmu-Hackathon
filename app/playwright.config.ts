import { defineConfig, devices } from "@playwright/test";

/**
 * `npm run e2e`: the customer app (grilling-log Q55, pic/v3-customer) walked on a 390×844 phone against a running
 * server with the judges' sample shop (review 2026-12-07 r1: the customer path had no end-to-end check). The demo's
 * specs went with the demo mode (ticket real-shop/22). The server is not started here: building in this folder
 * would replace the .next of a server already running from it. Start one from a copy of the app (deploy-checklist §2):
 *
 *   SESSION_SECRET, COOKIE_SECRET, STOCKVIA_SAMPLE_ORDERS=1, a fresh STOCKVIA_DATA_DIR;
 *   npm run migrate && npm run sample-shop -- load-judges && npm run build && npx next start -p 3994
 *
 * and point E2E_SHOP_URL at it (default http://localhost:3994). Each test places a real sample order (never charged).
 * Delete the copy's .env.production.local first: `next start` reads it, and its DATABASE_URL is the live Supabase.
 */
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_SHOP_URL?.trim() || "http://localhost:3994",
    ...devices["Pixel 7"],
    viewport: { width: 390, height: 844 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{ name: "phone", use: { browserName: "chromium" } }],
});
