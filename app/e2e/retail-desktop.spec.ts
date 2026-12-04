import { devices, expect, test } from "@playwright/test";
import { enterAs } from "./enter";

test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: devices["Desktop Chrome"].userAgent });

test("Stockvia desktop keeps the role flows and retail routes separate from the original bakery", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Stockvia");
  await expect(page.getByRole("heading", { name: "Try Stockvia" })).toBeVisible();
  await enterAs(page, "staff");
  await page.getByRole("link", { name: "Open shelf check" }).click();
  await expect(page.getByRole("heading", { name: "Shelf check · today" })).toBeVisible();
  await expect(page.getByText("Dairy Segar Whipping Cream 1 L")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/\bRM\b|Bake Plan|RotiPilot/i);
  // Staff on an Owner page go to their own home, which says why (review r4 nit).
  await page.goto("/owner/replenishment");
  await expect(page).toHaveURL(/\/staff\?only=owner$/);
  await expect(page.getByRole("status").filter({ hasText: "That page is the Owner's" })).toBeVisible();

  await page.goto("/");
  await enterAs(page, "owner");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Replenishment" }).click();
  await expect(page.getByRole("heading", { name: "Tomorrow's replenishment plan" })).toBeVisible();
  await page.getByRole("link", { name: /Next · what to buy/ }).click();
  await expect(page.getByRole("heading", { name: "What to buy" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Bake Plan|Recipe|RotiPilot/i);
  for (const oldPath of ["/owner/bake-plan", "/staff/bake-plan"]) {
    expect((await page.goto(oldPath))?.status()).toBe(404);
  }
  await page.goto("/staff/shelf-check");
  await expect(page).toHaveURL(/\/owner\?only=staff$/);
  await expect(page.getByRole("status").filter({ hasText: "That page is Staff's" })).toBeVisible();
});
