import { defineConfig, devices } from "@playwright/test";

/**
 * `npm run e2e`: the demo as a judge uses it, on a phone-sized screen, against a production build
 * (the dev overlay and dev-only error messages are not what judges see). Spec Seam 2.
 *
 * Browser: Chromium revision 1223, the one Playwright 1.60 expects; it is shared with the Python
 * Playwright already on this machine (%LOCALAPPDATA%\ms-playwright), so nothing is downloaded.
 */
const PORT = 3130;

export default defineConfig({
  testDir: "e2e",
  // One worker: the tests share one server and its bounded number of demo sandboxes.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices["Pixel 7"],
    viewport: { width: 375, height: 812 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{ name: "phone", use: { browserName: "chromium" } }],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 300_000,
    reuseExistingServer: false,
    // The default sandbox limit (3), as on the server. A sandbox may be taken over after 8 s alone
    // instead of 3 min, so the tests (each a new judge) do not wait for each other.
    env: { DEMO_IDLE_SECONDS: "8" },
  },
});
