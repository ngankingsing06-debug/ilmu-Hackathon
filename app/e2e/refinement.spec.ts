import { devices, expect, test } from "@playwright/test";
import { enterAs } from "./enter";

test.use({ ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } });

test("Owner can leave replenishment after saving, receive a new stock alert and review bundle evidence", async ({ page }) => {
  const sku = "Baker's Choice Cake Flour 1 kg";
  await enterAs(page, "owner");
  await expect(page.getByRole("heading", { name: "Best sellers · last 7 days" })).toBeVisible();

  const bell = page.getByRole("button", { name: "Notifications" });
  await bell.click();
  const centre = page.getByRole("dialog", { name: "Notifications" });
  await expect(centre.getByText("Near expiry", { exact: false })).toBeVisible();
  await centre.locator("li").filter({ hasText: "Near expiry" }).getByText("View evidence", { exact: true }).first().click();
  await expect(centre.getByText(/earliest-expiring eligible batch/)).toBeVisible();
  await centre.getByRole("button", { name: "Mark all as read" }).click();
  await expect(centre.getByRole("button", { name: "Mark all as read" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();

  const rail = page.getByRole("navigation", { name: "Main" });
  await rail.getByRole("link", { name: "Replenishment" }).click();
  const forecast = page.getByRole("group", { name: sku, exact: true }).locator("output");
  const planned = Number(await forecast.textContent());
  await page.getByRole("button", { name: `One more ${sku}` }).click();
  await rail.getByRole("link", { name: "Today" }).click();
  await expect(page).toHaveURL(/\/owner$/);
  await rail.getByRole("link", { name: "Replenishment" }).click();
  await expect(forecast).toHaveText(String(planned + 1));
  await rail.getByRole("link", { name: "Today" }).click();

  await page.locator('input[type="file"]').setInputFiles({
    name: "stockout.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`receipt_id,sold_at,product,quantity,unit_price\nREFINEMENT-1,2026-11-30T09:15:00+08:00,${sku},72,7.90\n`),
  });
  await expect(page.getByRole("status", { name: "Last POS upload" })).toContainText("1 receipt imported");
  const toast = page.locator(".notify-toast");
  await expect(toast).toContainText(sku, { timeout: 25_000 });
  await toast.getByRole("button", { name: "View notifications" }).click();
  const stockout = centre.locator("li").filter({ hasText: "Out of stock" }).filter({ hasText: sku });
  await expect(stockout).toBeVisible();
  await stockout.getByRole("link").click();
  await expect(page).toHaveURL(/\/owner\/replenishment$/);
  await page.reload();
  await bell.click();
  await expect(centre.getByText(sku, { exact: true })).toBeVisible();
  await expect(toast).toHaveCount(0);
  await page.keyboard.press("Escape");

  await rail.getByRole("link", { name: "Reports" }).click();
  await page.locator(".report-block").filter({ has: page.getByRole("heading", { name: "Basket analysis" }) }).getByText("View evidence", { exact: true }).click();
  const baskets = page.getByRole("region", { name: "Basket analysis" });
  await expect(baskets.getByRole("columnheader", { name: "Confidence A → B" })).toBeVisible();
  await expect(baskets.getByRole("columnheader", { name: "Confidence B → A" })).toBeVisible();
  await expect(baskets.getByText("Consider a bundle promotion").first()).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy promotion draft" }).click();
  await expect(page.getByText("Draft copied.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Shop the pair:/);
  await page.locator(".report-block").filter({ has: page.getByRole("heading", { name: "Demand forecast" }) }).getByText("View evidence", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Demand forecast" }).getByRole("columnheader", { name: "Holiday factor" })).toBeVisible();

  await enterAs(page, "staff");
  expect((await page.request.get("/api/owner/alerts")).status()).toBe(401);
  await expect(bell).toHaveCount(0);
});
