import { expect, test } from "@playwright/test";
import { enterAs } from "./enter";

test("Owner Manage searches local product identifiers, shows ledger alerts and exports live reports", async ({ page }) => {
  await enterAs(page, "owner");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Manage" }).click();
  await expect(page.getByRole("heading", { name: "Manage" })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search products" });
  await search.fill("Whipping");
  await expect(page.getByRole("heading", { name: "Dairy Segar Whipping Cream 1 L" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Cake Flour/ })).toHaveCount(0);
  await page.getByText("Expiry and batches", { exact: true }).click();
  await expect(page.getByText(/2026-12-03 · 24/)).toBeVisible();
  await page.getByRole("button", { name: "Edit local details" }).click();
  await page.getByLabel("SKU", { exact: true }).fill("WHIP-1L");
  await page.getByLabel("Barcode", { exact: true }).fill("0123456789012");
  await page.getByLabel("Product image").setInputFiles("public/stockvia-192.png");
  await page.getByRole("button", { name: "Save details" }).click();
  await page.reload();
  await search.fill("0123456789012");
  await expect(page.getByRole("img", { name: "Dairy Segar Whipping Cream 1 L" })).toBeVisible();

  await page.getByRole("link", { name: "Actions", exact: true }).click();
  await expect(page.locator("main").getByText("Near expiry", { exact: true }).first()).toBeVisible();
  // The sample shop opens with today's sales in (review 2026-12-04 r3, I1): no "POS export is missing" alert.
  await expect(page.getByRole("heading", { name: "Today’s POS export is missing" })).toHaveCount(0);
  await page.getByRole("link", { name: "Integrations", exact: true }).click();
  await expect(page.getByText("Not connected", { exact: true })).toBeVisible();
  await page.getByText("Product mapping", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Product mapping" }).getByRole("cell", { name: "Dairy Segar Whipping Cream 1 L" })).toHaveCount(2);
  await page.getByRole("link", { name: "Open POS CSV import" }).click();
  // Today's sample export is already in (review r3, I1): the POS card offers to upload again.
  await expect(page.getByText("POS synced", { exact: true })).toBeVisible();
  await expect(page.getByText("Upload again", { exact: true })).toBeVisible();
  // No import attempt to list: the 192 receipts are checked in the sales report below.
  await page.goto("/owner/workspace?view=integrations");
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Basket analysis" })).toBeVisible();
  await page.locator(".report-block").filter({ has: page.getByRole("heading", { name: "Long-term decline" }) }).getByText("View evidence", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Long-term decline" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Sales trend" })).toBeVisible();
  const dailySales = page.getByRole("region", { name: "Sales report" });
  await expect(dailySales).toBeHidden();
  await page.getByText("View daily sales", { exact: true }).click();
  await expect(dailySales).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV · Sales report" }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe("stockvia-sales-report.csv");
  const stream = await download.createReadStream();
  let csv = "";
  for await (const chunk of stream) csv += chunk.toString();
  expect(csv).toContain('"2026-11-30","192","216"');
});

test("Owner and Staff share the language preference and desktop, tablet and mobile routes remain contained", async ({ page }) => {
  await enterAs(page, "owner");
  for (const [width, height] of [[1440, 900], [768, 1024], [360, 800]] as const) {
    await page.setViewportSize({ width, height });
    for (const view of ["catalog", "actions", "reports", "integrations"]) {
      await page.goto(`/owner/workspace?view=${view}`);
      await expect(page.getByRole("heading", { name: "Manage", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
      if (view === "reports") {
        expect(await page.locator(".performance-kpis dd").evaluateAll((items) => items.every((item) => item.scrollWidth <= item.clientWidth))).toBe(true);
      }
    }
  }
  const language = page.locator("#stockvia-language");
  await language.selectOption("zh");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  await expect(language).toHaveValue("zh");
  await expect(page.getByRole("heading", { name: "连接状态" })).toBeVisible();
  await page.reload();
  await expect(language).toHaveValue("zh");
  await language.selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await enterAs(page, "staff");
  await language.selectOption("ms");
  await expect(page.getByRole("link", { name: "Buka semakan rak" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ms");
  // Staff on an Owner page go to their own home, which says why (review r4 nit).
  await page.goto("/owner/workspace");
  await expect(page).toHaveURL(/\/staff\?only=owner$/);
  await expect(page.getByRole("status").filter({ hasText: "Halaman itu untuk Pemilik" })).toBeVisible();
});
