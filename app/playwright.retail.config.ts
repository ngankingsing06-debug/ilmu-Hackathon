import { defineConfig } from "@playwright/test";

const devUrl = process.env.STOCKVIA_E2E_URL;
const baseURL = devUrl ?? "http://127.0.0.1:3103";

export default defineConfig({
  testDir: "e2e",
  testMatch: /retail(?:-mobile)?\.spec\.ts$/,
  outputDir: ".next/stockvia-retail-tests",
  workers: 2,
  timeout: 65_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    browserName: "chromium",
    launchOptions: { executablePath: process.env.STOCKVIA_E2E_CHROMIUM },
    screenshot: "only-on-failure",
  },
  webServer: devUrl ? undefined : {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3103",
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: true,
  },
});
