import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const routes = [
  "dashboard", "sales", "sales/products", "sales/categories", "sales/integration", "products",
  "inventory", "inventory/batches", "inventory/movements", "optimization",
  "insights/forecast", "insights/basket", "insights/risk", "insights/signals",
  "purchasing", "purchasing/stage%3Aplanning", "purchasing/stage%3Acompare", "purchasing/stage%3Aexecution",
  "orders", "suppliers", "reports", "reports/inventory", "reports/purchasing", "reports/recommendations",
  "reports/optimization", "settings", "settings/integrations", "settings/notifications", "settings/users", "settings/automation",
];

test("phone workspace routes fit the page with contained data tables", async ({ page }) => {
  test.setTimeout(100_000);
  await page.goto("/sample");
  const language = page.getByRole("banner").locator('select[name="interface-language"]');
  for (const [width, height, lang] of [[390, 844, "en"], [320, 680, "en"], [320, 680, "zh"], [320, 680, "ms"]] as const) {
    await page.setViewportSize({ width, height });
    await language.selectOption(lang);
    for (const route of routes) {
      await page.goto(`/sample#${route}`);
      await expect(page.locator("main h1")).toBeVisible();
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        { message: `${width}px ${lang} ${route}` }).toBeLessThanOrEqual(1);
    }
  }
});

test("touch navigation, languages, notifications and keyboard-height dialogs remain accessible", async ({ page }) => {
  test.setTimeout(100_000);
  await page.goto("/sample");
  const navigation = page.getByRole("navigation", { name: "Mobile navigation" });
  await navigation.getByRole("link", { name: "Inventory" }).tap();
  await expect(page.getByRole("heading", { name: "Inventory", exact: true })).toBeVisible();
  await navigation.getByRole("button", { name: "More" }).tap();
  const directory = page.getByRole("dialog", { name: "Workspace navigation" });
  await directory.getByRole("link", { name: "Product catalog" }).tap();
  await expect(page.getByRole("heading", { name: "Product catalog", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Notifications/ }).tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).tap();

  for (const [width, height, lang] of [[320, 680, "ms"], [360, 780, "zh"], [375, 667, "en"], [390, 844, "ms"], [430, 932, "zh"], [768, 1024, "en"], [1024, 768, "ms"], [844, 390, "en"], [1440, 960, "en"]] as const) {
    await page.setViewportSize({ width, height });
    await page.getByRole("banner").locator('select[name="interface-language"]').selectOption(lang);
    for (const route of ["dashboard", "inventory", "optimization", "purchasing/stage%3Acompare", "settings"]) {
      await page.goto(`/sample#${route}`);
      await expect(page.locator("main h1")).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `${width}px ${lang} ${route}` }).toBeLessThanOrEqual(1);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sample#inventory");
  await page.getByRole("button", { name: "Record movement" }).tap();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 390, height: 405 });
  await dialog.getByRole("spinbutton", { name: /Quantity/ }).first().fill("2");
  await expect(dialog.getByRole("button", { name: "Record movement" })).toBeInViewport();
  await dialog.getByRole("button", { name: "Close dialog" }).tap();
  await page.getByLabel("Demo role").selectOption("staff");
  await navigation.getByRole("button", { name: "More" }).tap();
  await expect(directory.getByRole("link", { name: "Purchasing" })).toHaveCount(0);
});

test("a signed-out phone offers the real sign-in entry without rendering sample records", async ({ page }) => {
  let finishSession!: () => void;
  const session = new Promise<void>((resolve) => { finishSession = resolve; });
  await page.route("**/api/retail/v1/session", async (route) => {
    await session;
    await route.fulfill({ status: 401, json: {} });
  });
  await page.goto("/#products");
  try {
    await expect(page.getByRole("status")).toContainText("Loading workspace");
  } finally {
    finishSession();
  }
  await expect(page.getByRole("heading", { name: "Sign in to Stockvia" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeInViewport();
  await expect(page.getByText("Northline Supply")).toHaveCount(0);
});

test("phone purchasing shows editable item cards and links recorded order counts to the register", async ({ page }) => {
  await page.goto("/sample#purchasing");
  const plan = page.getByRole("table", { name: "Plan lines" });
  await expect(plan).toBeVisible();
  expect(await plan.evaluate((table) => table.scrollWidth - table.clientWidth)).toBeLessThanOrEqual(1);
  const oat = plan.getByRole("row").filter({ hasText: "Oat Milk" });
  await expect(oat).toContainText("BEV-112");
  await expect(oat).toContainText("North Dairy Supply");
  const total = page.locator(".rp-plan-total");
  const initialTotal = await total.innerText();
  const qty = oat.getByRole("spinbutton", { name: /Oat Milk/ });
  await qty.fill("0");
  await expect(page.getByRole("button", { name: "Approve sample plan" })).toBeDisabled();
  await qty.fill("24");
  await expect(total).not.toHaveText(initialTotal);

  const tools = page.getByText("Procurement tools and history", { exact: true });
  await expect(page.getByRole("navigation", { name: "Procurement workflow" })).toBeHidden();
  await tools.tap();
  await expect(page.getByRole("navigation", { name: "Procurement workflow" }).getByRole("link")).toHaveCount(4);
  const orders = page.getByRole("navigation", { name: "Purchase orders", exact: true });
  const inTransit = orders.getByRole("link", { name: /In Transit/ });
  await expect(inTransit).toContainText(/\d/);
  await inTransit.tap();
  await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("In Transit");
  await expect(page.getByRole("table", { name: "Purchase order register" })).toContainText("In Transit");
  await page.goBack();
  await page.getByRole("button", { name: "Approve sample plan" }).tap();
  await expect(page.getByRole("heading", { name: "Purchase orders", exact: true })).toBeVisible();
});
