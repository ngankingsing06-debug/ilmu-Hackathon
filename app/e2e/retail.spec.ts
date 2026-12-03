import { expect, test } from "@playwright/test";
import type { RetailSession } from "../src/retail/contracts";

const mobile = process.env.STOCKVIA_MOBILE_E2E === "1";
test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 }, isMobile: mobile, hasTouch: mobile });
const api = "**/api/retail/v1";
const pageOf = <T,>(items: T[], nextCursor: string | null = null, previousCursor: string | null = null) => ({ items, nextCursor, previousCursor });
const ready: RetailSession = {
  workspace: { id: "shop", name: "Corner Market", locale: "en-MY", currency: "MYR", timeZone: "Asia/Kuala_Lumpur", businessDate: "2026-12-01" },
  user: { id: "cashier", name: "Sales Clerk", role: "Staff" },
  sections: ["products", "inventory", "pos", "sales", "orders", "insights"],
  actions: ["completeSale", "receiveOrder"],
  csrfToken: "test-only",
};
const product = { id: "p1", version: "1", name: "Pantry Oats", sku: "OAT-001", barcode: "955001", brand: "", category: "Pantry",
  unit: "pack", sellingPrice: 7, available: 12, minimum: 3, active: true };

test("an owner can move from today's tasks to a purchase, partial receiving and reports", async ({ page }) => {
  await page.goto("/sample");
  await expect(page.getByRole("heading", { name: "Business overview" })).toBeVisible();
  const tasks = page.getByRole("region", { name: "Today’s tasks" });
  await expect(tasks.getByRole("list", { name: "Action required" })).toBeVisible();
  await tasks.getByRole("link", { name: /Stock actions/ }).click();
  await expect(page.getByRole("heading", { name: "Inventory decisions" })).toBeVisible();
  await expect(page.getByText("Potential write-off", { exact: true }).first()).toBeVisible();
  await page.getByText("More stock tools", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Open what-if simulator" })).toBeVisible();
  await page.goBack();
  await tasks.getByRole("link", { name: "Review purchasing" }).click();
  const plan = page.getByRole("table", { name: "Plan lines" });
  const total = page.locator(".rp-plan-total");
  await expect(total).toBeVisible();
  const previous = await total.innerText();
  await plan.getByRole("spinbutton", { name: /Oat Milk/ }).fill("24");
  await expect(total).not.toHaveText(previous);
  await page.getByRole("button", { name: "Approve sample plan" }).click();
  const register = page.getByRole("table", { name: "Purchase order register" });
  const ordered = register.getByRole("row", { name: /Confirmed/ }).first();
  await ordered.getByRole("button", { name: /View order/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Receive goods" }).click();
  const receipt = page.getByRole("dialog");
  await receipt.getByLabel("Received now").first().fill("1");
  await receipt.getByLabel("Batch code").first().fill("UX-SAMPLE-TEST");
  await receipt.getByRole("button", { name: "Confirm received quantities" }).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByText("Partially Received", { exact: true })).toBeVisible();
  await detail.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("navigation", { name: mobile ? "Mobile navigation" : "Main navigation" }).getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("link", { name: "View reports", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sales performance" })).toBeVisible();
  if (mobile) await page.getByRole("button", { name: "More", exact: true }).click();
  const navigation = mobile ? page.getByRole("dialog", { name: "Workspace navigation" }) : page.getByRole("navigation", { name: "Main navigation" });
  if (mobile) await expect(navigation.getByRole("link", { name: "Overview", exact: true })).toHaveCount(0);
  await navigation.getByRole("link", { name: "Suppliers", exact: true }).click();
  await page.getByRole("button", { name: /^View .+ profile$/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Conversation", exact: true }).click();
  await expect(page.getByText("Supplier conversation unavailable in the sample")).toBeVisible();
});

test("a stock write with an uncertain result retains its retry key across a different successful write", async ({ page }) => {
  const requests: { quantity: number; key: string }[] = [];
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["inventory"], actions: ["adjustStock"],
  } }));
  await page.route(`${api}/read/inventory?*`, (route) => route.fulfill({ json: pageOf([]) }));
  await page.route(`${api}/read/productOptions?*`, (route) => route.fulfill({ json: pageOf([{ id: product.id, label: product.name }]) }));
  await page.route(`${api}/commands/adjustStock`, (route) => {
    const request = route.request();
    const key = request.headers()["idempotency-key"] ?? "";
    expect(key).toBeTruthy();
    requests.push({ quantity: request.postDataJSON().quantity, key });
    return requests.length === 1 ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { ok: true } });
  });
  await page.goto("/#inventory");
  const dialog = page.getByRole("dialog", { name: "Record stock movement" });
  const open = async () => {
    await page.getByRole("button", { name: "Record stock movement" }).click();
    await dialog.getByRole("combobox", { name: "Product", exact: true }).selectOption(product.id);
    await dialog.getByLabel("Reason or reference").fill("Receiving tally");
  };
  const post = async (quantity: string) => {
    await dialog.getByRole("spinbutton", { name: "Quantity", exact: true }).fill(quantity);
    await dialog.getByRole("button", { name: "Record movement" }).click();
  };
  await open();
  await post("2");
  await expect(dialog.getByRole("alert")).toContainText("The retail service is unavailable");
  await post("3");
  await expect(dialog).toHaveCount(0);
  await open();
  await post("2");
  await expect(dialog).toHaveCount(0);
  expect(requests.map(({ quantity }) => quantity)).toEqual([2, 3, 2]);
  expect(requests[0]?.key).not.toBe(requests[1]?.key);
  expect(requests[2]?.key).toBe(requests[0]?.key);
});

test("stock actions page reviews a prepared lot and approves the version without resubmitting stock inputs", async ({ page }) => {
  const commands: unknown[] = [];
  const recommendation = {
    id: "recommendation-1", version: "7", source: "analytics", status: "review", issue: "Expiring soon",
    title: "Prioritize earliest expiry (FEFO)", reason: "Demand supports selling the batch at its current price.",
    baselineLoss: 38.4, estimated: { wasteAvoided: 5 },
  };
  const record = {
    productId: product.id, productName: product.name, sku: product.sku, batchId: "batch-1", batchCode: "OATS-1",
    expiresOn: "2026-12-04", condition: "sellable", available: 8, exposed: 8, recommendation, options: [],
  };
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["inventory", "promotions"], actions: ["viewStockRecoveryCases", "viewStockRecovery", "approveRecoveryPlan"],
  } }));
  await page.route(`${api}/read/stockRecoveryCases?*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get("productId")).toBeNull();
    return route.fulfill({ json: query.get("cursor") === "next" ? pageOf([], null, "back") : pageOf([record], "next") });
  });
  await page.route(`${api}/read/stockRecovery?*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get("productId")).toBe("p1");
    expect(query.get("batchId")).toBe("batch-1");
    return route.fulfill({ json: { ...record, recommendation: { ...recommendation, status: commands.length ? "approved" : "review" } } });
  });
  await page.route(`${api}/commands/approveRecoveryPlan`, (route) => {
    commands.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/#optimization");
  await expect(page.getByRole("heading", { name: "Stock actions" })).toBeVisible();
  await expect(page.locator(".rp-sidebar").getByRole("link", { name: "Stock actions", exact: true })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Inventory views" }).getByRole("link", { name: "Stock actions" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Primary SKU")).toHaveCount(0);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("No stock decisions reported")).toBeVisible();
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await page.getByRole("link", { name: "Review recommendation" }).click();
  await expect(page.getByText("OATS-1", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("Potential write-off", { exact: true }).locator("+ dd")).toHaveText(/(?:RM|MYR)\s*38\.40/);
  await expect(page.getByText("Units potentially saved from disposal", { exact: true }).locator("+ dd")).toHaveText("5");
  await page.getByRole("button", { name: "Record owner approval" }).click();
  await expect(page.getByText("Approval recorded.", { exact: true })).toBeVisible();
  expect(commands).toEqual([{ id: "recommendation-1", version: "7" }]);
});

test("inventory surfaces real pending counts with a keyboard-accessible entry and keeps it owner-only in the sample", async ({ page }) => {
  const locales = [
    ["en", "Stock actions", "Review stock actions", "Urgent stock issues"],
    ["zh", "库存待办", "查看库存待办", "紧急库存问题"],
    ["ms", "Tindakan stok", "Semak tindakan stok", "Isu stok mendesak"],
  ] as const;
  await page.goto("/sample#inventory");
  for (const [language, heading, action, urgent] of locales) {
    if (!mobile) await page.setViewportSize({ width: language === "ms" ? 1100 : 1440, height: 960 });
    await page.locator('select[name="interface-language"]').selectOption(language);
    const brief = page.getByRole("region", { name: heading });
    await expect(brief.getByText(urgent, { exact: true }).locator("+ dd")).toHaveText(/^[1-9]\d*$/);
    expect(await brief.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    const cta = brief.getByRole("link", { name: action });
    await cta.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole("navigation").getByRole("link", { name: heading, exact: true })).toHaveAttribute("aria-current", "page");
    await page.goBack();
    await expect(brief).toBeVisible();
  }
  await page.locator('select[name="interface-language"]').selectOption("en");
  await page.getByLabel("Demo role").selectOption("staff");
  await page.goto("/sample#inventory");
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Stock actions" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Stock actions", exact: true })).toHaveCount(0);
});

test("connected inventory shows service totals and labels partial counts when totals are unavailable", async ({ page }) => {
  let response = "error";
  const requests: URLSearchParams[] = [];
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["inventory", "promotions"], actions: ["viewStockRecoveryCases"],
  } }));
  await page.route(`${api}/read/inventory?*`, (route) => route.fulfill({ json: pageOf([]) }));
  await page.route(`${api}/read/stockRecoveryCases?*`, (route) => {
    requests.push(new URL(route.request().url()).searchParams);
    const current = pageOf([{
      productId: "p1", productName: "Pantry Oats", condition: "expired", available: 2, exposed: 2, options: [],
    }], "next");
    if (response === "error") return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: response === "total" ? { ...current, summary: { pending: 24, urgent: 6, replenishment: 9, opportunities: 11 } } : current });
  });
  await page.goto("/#inventory");
  const brief = page.getByRole("region", { name: "Stock actions" });
  await expect(brief.getByText("Stock action summary unavailable")).toBeVisible();
  response = "total";
  await brief.getByRole("button", { name: "Retry" }).click();
  await expect(brief.getByText("Pending items").locator("+ dd")).toHaveText("24");
  await expect(brief.getByText("Pantry Oats")).toBeVisible();
  response = "page";
  await page.reload();
  await expect(brief.getByText("Counts from the first page")).toBeVisible();
  await expect(brief.getByText("Pending items").locator("+ dd")).toHaveText("1");
  expect(requests.length).toBeGreaterThanOrEqual(3);
  expect(requests.every((query) => query.get("limit") === "12" && !query.has("cursor"))).toBe(true);
});

test("sample stock actions keep expiry quantities and financial metrics distinct across languages", async ({ page }) => {
  for (const [language, title, moneyLabel] of [
    ["en", "Stock actions", "Potential write-off"],
    ["zh", "库存待办", "预计报废损失"],
    ["ms", "Tindakan stok", "Anggaran kerugian hapus kira"],
  ] as const) {
    if (!mobile) await page.setViewportSize({ width: language === "ms" ? 1100 : language === "zh" ? 1280 : 1440, height: 960 });
    await page.goto("/sample#promotions");
    await page.locator('select[name="interface-language"]').selectOption(language);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    const queue = page.locator(".rp-stock-actions");
    await expect(queue.locator("li").first()).toBeVisible();
    expect(await queue.locator("li").count()).toBeGreaterThan(1);
    const money = queue.locator("dt").filter({ hasText: moneyLabel }).first();
    await expect(money.locator("+ dd")).toHaveText(/(?:RM|MYR)\s*[\d.]+/);
    await expect(page.getByLabel("Primary SKU")).toHaveCount(0);
    expect(await queue.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.locator('select[name="interface-language"]').selectOption("en");
  const priced = page.locator(".rp-stock-actions > li").filter({ hasText: "Estimated purchase cost" }).first();
  const pricedSku = await priced.locator(".rp-product-identity small").textContent();
  const estimate = await priced.getByText("Estimated purchase cost", { exact: true }).locator("+ dd").textContent();
  await priced.getByRole("link", { name: "Review replenishment" }).click();
  const plan = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Requested quantity" }) });
  await expect(plan.locator("tbody tr")).toHaveCount(1);
  await expect(plan.locator("tbody tr")).toContainText(pricedSku!.trim());
  await expect(plan.locator("tbody tr")).toContainText(estimate!.trim());
  await page.goto("/sample#optimization");
  const writeOffLink = page.getByRole("link", { name: "Review write-off batches" }).first();
  const batchHref = await writeOffLink.getAttribute("href");
  await writeOffLink.click();
  await expect(page.getByRole("table", { name: "Inventory batches" })).toBeVisible();
  await page.getByRole("button", { name: /Record write-off/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("spinbutton", { name: /Quantity/ })).toHaveValue(/^[1-9]\d*(\.\d+)?$/);
  await dialog.getByLabel("Reason").fill("Expired batch verified on shelf");
  await dialog.getByRole("button", { name: "Record movement" }).click();
  await expect(dialog).toHaveCount(0);
  await page.goto("/sample#optimization");
  await expect(page.locator(".rp-stock-actions").locator(`a[href="${batchHref}"]`)).toHaveCount(0);
});

test("an unavailable session never loads sample data and the router respects server capabilities", async ({ page }) => {
  let signedIn = false;
  let reportRequests = 0;
  await page.route(`${api}/session`, (route) => signedIn ? route.fulfill({ json: ready }) : route.fulfill({ status: 503, json: {} }));
  await page.route(`${api}/read/products*`, (route) => route.fulfill({ json: pageOf([product]) }));
  await page.route(`${api}/read/reports*`, (route) => { reportRequests++; return route.fulfill({ status: 403 }); });
  await page.goto("/#products");
  await expect(page.getByRole("heading", { name: "Retail workspace unavailable" })).toBeVisible();
  await expect(page.getByText("Northline Supply")).toHaveCount(0);
  signedIn = true;
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(page.getByText("Corner Market", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pantry Oats" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reports", exact: true })).toHaveCount(0);
  await page.goto("/#reports");
  await expect(page.getByText("You do not have access to this page")).toBeVisible();
  expect(reportRequests).toBe(0);
  const storage = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
  expect(storage.local.filter((key) => key.includes("rotipilot"))).toEqual([]);
  expect(storage.session.filter((key) => key.includes("rotipilot"))).toEqual([]);
});

test("catalog pagination and search run on the API, and unavailable forecasts show no predictions", async ({ page }) => {
  const requests: URL[] = [];
  await page.route(`${api}/session`, (route) => route.fulfill({ json: ready }));
  await page.route(`${api}/read/products*`, (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const hasCursor = url.searchParams.get("cursor") === "next+/=";
    const search = url.searchParams.get("q");
    return route.fulfill({ json: search ? pageOf([]) : hasCursor
      ? pageOf([{ ...product, id: "p2", name: "Olive Oil" }], null, "first") : pageOf([product], "next+/=") });
  });
  await page.route(`${api}/read/forecast*`, (route) => route.fulfill({ json: pageOf([
    { id: "p1", sku: product.sku, productName: product.name, unit: "pack", horizonDays: 7, observedUnits: 1, result: { status: "insufficient-data", reason: "Only one sales day is available." } },
  ]) }));
  await page.goto("/#products");
  await expect(page.getByRole("link", { name: "Pantry Oats" })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("link", { name: "Olive Oil" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search records" }).fill("No such product");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("No matching products", { exact: true })).toBeVisible();
  expect(requests.length).toBeGreaterThanOrEqual(3);
  expect(requests.every((url) => url.searchParams.get("limit") === "25")).toBe(true);
  expect(requests.some((url) => url.searchParams.get("cursor") === "next+/=")).toBe(true);
  expect(requests.at(-1)?.searchParams.get("cursor")).toBeNull();
  await page.goto("/#insights/forecast");
  await expect(page.getByText("Insufficient data", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pantry Oats" }).click();
  await expect(page.getByRole("dialog")).toContainText("Only one sales day is available.");
  await expect(page.getByText("Estimated range", { exact: true })).toHaveCount(0);
});

test("catalog and inventory stay usable when a merchant photo fails to load", async ({ page }) => {
  const photo = "https://catalog.example.test/oats.webp";
  const session = { ...ready, sections: ["products", "inventory", "sales"] };
  await page.route(`${api}/session`, (route) => route.fulfill({ json: session }));
  await page.route(`${api}/read/products?*`, (route) => route.fulfill({ json: pageOf([{ ...product, imageUrl: photo }]) }));
  await page.route(`${api}/read/inventory?*`, (route) => route.fulfill({ json: pageOf([{
    productId: product.id, sku: product.sku, productName: product.name, unit: product.unit,
    available: product.available, incoming: 0, status: "In stock", nextExpiry: null, imageUrl: photo,
  }]) }));
  await page.route(photo, (route) => route.fulfill({ status: 404 }));

  await page.goto("/#products");
  const entry = page.getByRole("link", { name: "Pantry Oats" });
  await expect(entry).toBeVisible();
  await expect(entry.locator("img")).toHaveCount(0);
  await expect(entry.locator(".rp-product-monogram")).toBeVisible();
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  const stockTable = page.getByRole("table", { name: "Stock levels" });
  await expect(stockTable.getByText("Pantry Oats")).toBeVisible();
  await expect(stockTable.locator("img")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Stock risks" })).toHaveCount(0);
});

test("the former cashier link opens POS integration and CSV imports are history only", async ({ page }) => {
  const imports: unknown[] = [];
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, actions: ["importSales", "completeSale", "viewIntegrations", "viewSyncRuns", "viewProductMappings"],
  } }));
  await page.route(`${api}/read/integrations`, (route) => route.fulfill({ json: {
    stockSource: "business-database",
    connections: [{ id: "pos-1", name: "External POS", kind: "pos", access: "read", status: "connected", lastSuccessfulSync: "2026-12-01T03:00:00Z" }],
  } }));
  await page.route(`${api}/read/syncRuns?*`, (route) => route.fulfill({ json: pageOf([{
    id: "run-1", kind: "pos", state: "complete", startedAt: "2026-12-01T02:59:00Z", finishedAt: "2026-12-01T03:00:00Z", imported: 1, duplicates: 2, unmapped: 1,
    diagnostics: { skipped: 2, changed: 1, coverage: { from: "2026-11-29", to: "2026-12-01" }, issues: [{ row: 3, item: "Oats", reason: "Unknown SKU" }] },
  }]) }));
  await page.route(`${api}/read/productMappings?*`, (route) => route.fulfill({ json: pageOf([{
    id: "map-1", version: "1", externalCode: "PLU-1", externalName: "Oats", productId: null, productName: null,
  }]) }));
  await page.route(`${api}/commands/importSales`, (route) => {
    imports.push(route.request().postDataJSON());
    expect(route.request().headers()["x-csrf-token"]).toBe("test-only");
    expect(route.request().headers()["idempotency-key"]).toBeTruthy();
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/#pos");
  await expect(page.getByRole("heading", { name: "Data connections" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Synchronization and import history" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "POS product mapping" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Point of sale" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Complete sale" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Request sales sync" })).toHaveCount(0);
  await page.getByRole("button", { name: /Review import result/ }).click();
  await expect(page.getByRole("dialog").getByText("Skipped records").locator("+ dd")).toHaveText("2");
  await expect(page.getByRole("dialog").getByText("CSV row 3 · Oats · Unknown SKU")).toBeVisible();
  await page.getByRole("button", { name: "Review product mappings" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Unmapped", { exact: true }).last()).toBeVisible();
  await page.getByRole("button", { name: "Import sales CSV" }).click();
  const csv = "transaction_id,date,sku,quantity,unit_price\nR-1,2026-12-01,OAT-001,1,7";
  await page.getByRole("textbox", { name: "CSV text" }).fill(csv);
  await page.getByRole("button", { name: "Import transactions" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(imports).toEqual([{ csv, mode: "affect-inventory" }]);
});

test("purchase approval only submits the reviewed version with confirmed quote evidence", async ({ page }) => {
  const requests: unknown[] = [];
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["purchasing"], actions: ["viewPurchasePlans", "approvePurchasePlan"],
  } }));
  const line = { id: "line-1", productId: "p1", productName: "Pantry Oats", sku: "OAT-001", quantity: 10, unit: "pack", total: 30,
    reason: "Low stock", quoteId: "Q-1", quoteVersion: "4" };
  const plan = { status: "review", guidance: "Review supplier terms.", total: 30, risks: [] };
  await page.route(`${api}/read/purchasePlans?*`, (route) => route.fulfill({ json: pageOf([
    { ...plan, id: "plan-1", version: "v7", lines: [{ ...line, quoteState: "confirmed", quoteExpiresOn: "2026-12-01" }] },
    { ...plan, id: "plan-2", version: "v1", lines: [{ ...line, quoteState: "expired" }] },
  ]) }));
  await page.route(`${api}/read/replenishment?*`, (route) => route.fulfill({ json: pageOf([]) }));
  await page.route(`${api}/read/productOptions?*`, (route) => route.fulfill({ json: pageOf([]) }));
  await page.route(`${api}/commands/**`, (route) => {
    requests.push([new URL(route.request().url()).pathname, route.request().postDataJSON()]);
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/#purchasing");
  await page.getByRole("row", { name: /plan-2/ }).getByRole("button", { name: "Review plan" }).click();
  await expect(page.getByRole("button", { name: "Record owner approval" })).toHaveCount(0);
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("row", { name: /plan-1/ }).getByRole("button", { name: "Review plan" }).click();
  await page.getByRole("button", { name: "Record owner approval" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(requests).toEqual([["/api/retail/v1/commands/approvePurchasePlan", { id: "plan-1", version: "v7" }]]);
});

test("connected notifications alert on new versions and retain the action after reading", async ({ page }) => {
  let version = 0;
  let read = true;
  const posts: unknown[] = [];
  await page.clock.install({ time: new Date("2026-12-01T06:00:00Z") });
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["purchasing"], actions: ["viewNotifications", "updateNotification"],
  } }));
  await page.route(`${api}/read/notificationPreferences`, (route) => route.fulfill({ json: { popups: "important" } }));
  await page.route(`${api}/read/notifications?*`, (route) => route.fulfill({ json: {
    nextCursor: null, unreadCount: read ? 0 : 1, items: [{
      id: "stock-a", version: String(version + 1), alertVersion: version,
      severity: version > 0 ? "critical" : "warning", category: "inventory", status: "action-required",
      title: version > 0 ? "Out of stock" : "Low stock", reason: "Count from the synchronized inventory feed.",
      createdAt: "2026-12-01T05:00:00Z", read, dismissed: false, product: { name: product.name, sku: product.sku },
      target: { kind: "replenishment", productId: product.id },
    }],
  } }));
  await page.route(`${api}/read/replenishment?*`, (route) => route.fulfill({ json: pageOf([]) }));
  await page.route(`${api}/commands/updateNotification`, (route) => {
    posts.push(route.request().postDataJSON());
    expect(route.request().headers()["x-csrf-token"]).toBe("test-only");
    read = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/#purchasing");
  const bell = page.locator(".rp-notice-bell");
  await bell.click();
  await expect(page.getByRole("dialog").getByText("Low stock", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".rp-notice-popup")).toHaveCount(0);
  version = 1;
  read = false;
  await page.clock.runFor(31_000);
  const popup = page.locator(".rp-notice-popup");
  await expect(popup).toContainText("Out of stock");
  await popup.getByRole("button", { name: "Close notification preview" }).click();
  await page.clock.runFor(31_000);
  await expect(popup).toHaveCount(0);
  await bell.click();
  const notifications = page.getByRole("dialog");
  await notifications.getByRole("button", { name: "Mark as read" }).click();
  await expect(notifications.getByText("Read", { exact: true })).toBeVisible();
  await expect(notifications.getByText("Action required", { exact: true })).toBeVisible();
  await expect(bell).toHaveAccessibleName("Notifications");
  const filtered = page.waitForRequest((request) => new URL(request.url()).searchParams.get("productId") === product.id && request.url().includes("/replenishment"));
  await notifications.getByRole("link", { name: "Open related record" }).click();
  await filtered;
  expect(posts).toEqual([{ id: "stock-a", version: "2", action: "read" }]);
});

test("stock recovery keeps the linked lot and the supplier draft scoped to that case", async ({ page }) => {
  const drafts: unknown[] = [];
  let expired = false;
  let closedWindow = false;
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["promotions", "products", "inventory", "suppliers"],
    actions: ["viewStockRecovery", "viewSupplierConversations", "draftMessage", "draftRecoveryMessage"],
  } }));
  await page.route(`${api}/read/product?*`, (route) => route.fulfill({ json: { ...product, costPrice: 5 } }));
  await page.route(`${api}/read/productOptions?*`, (route) => route.fulfill({ json: pageOf([]) }));
  await page.route(`${api}/read/supplierOptions?*`, (route) => route.fulfill({ json: pageOf([{ id: "s1", label: "City Wholesale" }]) }));
  await page.route(`${api}/read/supplierConversations?*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get("productId")).toBe("p1");
    expect(query.get("batchId")).toBe("lot-1");
    return route.fulfill({ json: pageOf([{ id: "m1", at: "2026-12-01T05:00:00Z", participant: "City Wholesale",
      text: "Please provide the lot code for review.", state: "received" }]) });
  });
  await page.route(`${api}/read/stockRecovery?*`, (route) => {
    expect(new URL(route.request().url()).searchParams.get("batchId")).toBe("lot-1");
    return route.fulfill({ json: { productId: "p1", batchId: "lot-1", batchCode: "LOT-1", expiresOn: "2026-12-03", condition: expired ? "expired" : "sellable",
      available: 8, exposed: 8, locationCount: 1, supplierId: "s1",
      ...(closedWindow ? { returnRequestBy: "2000-01-01T12:00:00+08:00" } : {}),
      recommendation: expired ? undefined : { id: "rec-1", version: "1", source: "analytics", status: "awaiting-supplier",
        title: "Review supplier inquiry", reason: "Confirm the recorded supplier's return terms.",
        nextAction: { kind: "supplier-inquiry", inquiry: "return", quantity: 4 } },
      options: [{ strategy: "return", status: "awaiting-supplier", evidence: "Awaiting the verified supplier decision." }] } });
  });
  await page.route(`${api}/commands/draftMessage`, (route) => {
    drafts.push(route.request().postDataJSON());
    return route.fulfill({ json: { text: "Draft asking about LOT-1.", sourceQuoteIds: [] } });
  });
  await page.goto(`/#optimization/${encodeURIComponent("case?product=p1&batch=lot-1")}`);
  await expect(page.getByRole("heading", { name: "Stock actions" })).toBeVisible();
  await expect(page.getByText("Please provide the lot code for review.")).toBeVisible();
  await page.getByText("Advanced analysis and simulator", { exact: true }).click();
  await expect(page.getByRole("row", { name: /Supplier return/ })).toContainText("Awaiting supplier");
  await expect(page.getByLabel("Quantity", { exact: true })).toHaveValue("4");
  await page.getByRole("button", { name: "Draft return inquiry" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Message draft" })).toHaveValue(/Pantry Oats.*OAT-001/);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Prepare assisted draft" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Message draft" })).toHaveValue("Draft asking about LOT-1.");
  expect(drafts).toEqual([{ kind: "return", productId: "p1", supplierId: "s1", batchId: "lot-1", quantity: 4 }]);
  closedWindow = true;
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "The recorded supplier return window has closed." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Draft return inquiry" })).toBeDisabled();
  expired = true;
  await page.reload();
  await page.getByText("Advanced analysis and simulator", { exact: true }).click();
  const options = page.getByRole("table", { name: "Stock recovery options" });
  await expect(options.getByRole("row")).toHaveCount(2);
  await expect(options.getByRole("row", { name: /Stock write-off/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Marketing strategies" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Draft return inquiry" })).toHaveCount(0);
});

test("supplier negotiation requires confirmed non-contract eligibility", async ({ page }) => {
  const drafts: unknown[] = [];
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["purchasing"], actions: ["draftMessage"],
  } }));
  await page.route(`${api}/read/quotes?*`, (route) => route.fulfill({ json: pageOf([]) }));
  await page.route(`${api}/read/productOptions?*`, (route) => route.fulfill({ json: pageOf([]) }));
  const offer = { quoteVersion: "1", quantity: 10, unitCost: 5, deliveryFee: 0, discount: 0, total: 50, arrivesOn: "2026-12-02", onTime: true };
  await page.route(`${api}/read/comparison?*`, (route) => route.fulfill({ json: {
    productId: product.id, requestedQuantity: 10, recommendedQuoteId: "fixed", rationale: null,
    items: [{ ...offer, quoteId: "fixed", supplierName: "Fixed Supplier", isContract: true },
      { ...offer, quoteId: "unknown", supplierName: "Unknown Supplier" }, { ...offer, quoteId: "eligible", supplierName: "Eligible Supplier", isContract: false }],
  } }));
  await page.route(`${api}/commands/draftMessage`, (route) => {
    drafts.push(route.request().postDataJSON());
    return route.fulfill({ json: { text: "Please review the price for these items.", sourceQuoteIds: ["eligible"] } });
  });
  await page.goto("/#purchasing/stage%3Acompare%3Ap1");
  await page.getByRole("spinbutton", { name: "Requested quantity" }).fill("10");
  await page.getByRole("button", { name: "Compare quotes" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Fixed Supplier" })).toContainText("Contract supplier · Fixed terms");
  await expect(page.getByRole("row").filter({ hasText: "Unknown Supplier" })).toContainText("Negotiation eligibility not reported");
  await expect(page.getByRole("button", { name: "Draft negotiation" })).toHaveCount(1);
  await page.getByRole("button", { name: "Draft negotiation" }).click();
  await page.getByRole("button", { name: "Prepare draft" }).click();
  await expect(page.getByLabel("Message draft")).toHaveValue("Please review the price for these items.");
  expect(drafts).toEqual([{ kind: "negotiation", productId: "p1", quantity: 10, quoteId: "eligible" }]);
});

test("confirmed orders expose a manual WhatsApp draft and recorded payment terms without updating the order", async ({ page }) => {
  const commands: string[] = [];
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["orders", "suppliers"], actions: ["transitionOrder"],
  } }));
  await page.route(`${api}/read/order?*`, (route) => route.fulfill({ json: {
    id: "PO-22", version: "1", supplierId: "s1", supplierName: "City Wholesale", status: "Confirmed",
    createdOn: "2026-12-01", expectedOn: "2026-12-03", allowedActions: ["order"], paymentStatus: "monthly_terms", paymentDueOn: "2026-12-31",
    lines: [{ id: "line-1", productId: product.id, productName: product.name, sku: product.sku, unit: "pack", ordered: 10, received: 0 }],
  } }));
  await page.route(`${api}/read/supplier?*`, (route) => route.fulfill({ json: {
    id: "s1", version: "1", name: "City Wholesale", phone: "+60123456780", whatsapp: "+60 12-345 6789", email: "", contact: "", active: true,
  } }));
  await page.route(`${api}/commands/**`, (route) => { commands.push(route.request().url()); return route.fulfill({ status: 500 }); });
  await page.goto("/#orders/PO-22");
  await expect(page.getByText("Monthly terms", { exact: true })).toBeVisible();
  await expect(page.getByText("Payment due date").locator("+ dd")).toContainText("31");
  await page.getByRole("button", { name: "Review supplier order draft" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Open draft in WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/60123456789\?text=/);
  await expect(dialog.getByLabel("Message draft")).toHaveValue(/PO-22.*Pantry Oats.*10 pack/s);
  expect(commands).toHaveLength(0);
});

test("a linked purchase plan opens directly and approves only the repriced version", async ({ page }) => {
  const approvals: unknown[] = [];
  const line = { id: "line-1", productId: "p1", productName: "Pantry Oats", sku: "OAT-001", unit: "pack", quantity: 10,
    total: 30, reason: "Replenish safely", quoteId: "q1", quoteVersion: "v1", quoteState: "confirmed" };
  const plan = { id: "plan-a", version: "v1", status: "review", guidance: "Based on recorded quotes", lines: [line], total: 30, risks: [] };
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["purchasing"], actions: ["viewPurchasePlans", "approvePurchasePlan", "repricePurchasePlan"],
  } }));
  await page.route(`${api}/read/purchasePlans?*`, (route) => {
    expect(new URL(route.request().url()).searchParams.get("id")).toBe(plan.id);
    return route.fulfill({ json: pageOf([plan]) });
  });
  await page.route(`${api}/read/purchasePlanPreview?*`, (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("version")).toBe("v1");
    expect(JSON.parse(url.searchParams.get("amounts")!)).toEqual([["line-1", 12]]);
    return route.fulfill({ json: { ...plan, version: "v2", total: 42, lines: [{ ...line, quantity: 12, total: 42 }] } });
  });
  await page.route(`${api}/commands/approvePurchasePlan`, (route) => {
    approvals.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/#purchasing/stage%3Aapproval%3Aplan-a");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (!mobile) await dialog.getByText("Adjust quantities", { exact: true }).click();
  await dialog.getByRole("spinbutton", { name: /OAT-001/ }).fill("12");
  await expect(dialog.getByRole("button", { name: "Record owner approval" })).toHaveCount(0);
  await expect(dialog.getByRole("row", { name: /Pantry Oats/ })).toContainText("42.00");
  await dialog.getByRole("button", { name: "Record owner approval" }).click();
  await expect(dialog).toHaveCount(0);
  expect(approvals).toEqual([{ id: "plan-a", version: "v2" }]);
});

test("phone order shortcuts apply existing API status filters and account details remain accessible", async ({ page }) => {
  test.skip(!mobile, "The desktop keeps its existing order entry and account display");
  let nextCursor: string | null = null;
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["purchasing", "orders"], actions: [],
  } }));
  await page.route(`${api}/read/orders?*`, (route) => route.fulfill({ json: pageOf([
    { id: "PO-1", version: "1", supplierId: "s1", supplierName: "Supply Co", status: "Partially Received", createdOn: "2026-12-01", expectedOn: "2026-12-02" },
  ], nextCursor) }));
  await page.goto("/#purchasing");
  await page.getByRole("button", { name: "Account" }).tap();
  const account = page.getByRole("dialog", { name: "Account" });
  await expect(account).toContainText("Sales Clerk");
  await account.getByRole("button", { name: "Close dialog" }).tap();
  const orders = page.getByRole("navigation", { name: "Purchase orders", exact: true });
  const read = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname.endsWith("/read/orders") && url.searchParams.get("status") === "Partially Received";
  });
  const partial = orders.getByRole("link", { name: /Partially Received/ });
  await expect(partial.locator("strong")).toHaveText("1");
  await partial.tap();
  await read;
  await expect(page.getByRole("combobox", { name: "Order status" })).toHaveValue("Partially Received");
  nextCursor = "more";
  const list = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith("/read/orders") && !url.searchParams.has("status");
  });
  await page.goBack();
  await list;
  await expect(partial).toBeVisible();
  await expect(partial.locator("strong")).toHaveCount(0);
});

test("partial receiving submits only entered quantities and reloads authorized order details", async ({ page }) => {
  let received = 0;
  let version = "v1";
  const bodies: unknown[] = [];
  await page.route(`${api}/session`, (route) => route.fulfill({ json: ready }));
  await page.route(`${api}/read/order?*`, (route) => route.fulfill({ json: {
    id: "PO-41", version, supplierId: "s1", supplierName: "City Wholesale", status: received ? "Partially Received" : "In Transit",
    createdOn: "2026-11-30", expectedOn: "2026-12-01", allowedActions: ["receive"],
    lines: [
      { id: "line-1", productId: product.id, productName: product.name, sku: product.sku, unit: "pack", ordered: 10, received },
      { id: "line-2", productId: "p2", productName: "Tea", sku: "TEA-01", unit: "box", ordered: 5, received: 0 },
    ],
  } }));
  await page.route(`${api}/commands/receiveOrder`, (route) => {
    bodies.push(route.request().postDataJSON());
    received = 4;
    version = "v2";
    return route.fulfill({ json: { ok: true, id: "PO-41" } });
  });
  await page.goto("/#orders/PO-41");
  await expect(page.getByRole("heading", { name: "PO-41" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Unit cost" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Confirm purchase order" })).toHaveCount(0);
  await page.getByRole("button", { name: "Receive goods" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Confirm received quantities" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Enter at least one");
  expect(bodies).toHaveLength(0);
  const line = dialog.getByRole("group", { name: /Pantry Oats/ });
  await line.getByRole("spinbutton", { name: "Received now" }).fill("4");
  await line.getByLabel("Batch code").fill("LOT-A");
  await dialog.getByRole("button", { name: "Confirm received quantities" }).click();
  await expect(page.getByText("Partially Received", { exact: true })).toBeVisible();
  expect(bodies).toEqual([{ id: "PO-41", version: "v1", lines: [{ lineId: "line-1", quantity: 4, batchCode: "LOT-A" }] }]);
  await page.getByRole("button", { name: "Receive goods" }).click();
  await expect(dialog.getByRole("group", { name: /Pantry Oats.*6 pack due/ })).toBeVisible();
});

test("order progress refreshes from recorded logistics events without posting a transition", async ({ page }) => {
  let arrived = false;
  const commands: string[] = [];
  await page.clock.install({ time: new Date("2026-12-01T06:00:00Z") });
  await page.route(`${api}/session`, (route) => route.fulfill({ json: ready }));
  await page.route(`${api}/commands/**`, (route) => { commands.push(route.request().url()); return route.fulfill({ status: 403 }); });
  await page.route(`${api}/read/order?*`, (route) => route.fulfill({ json: {
    id: "PO-8", version: arrived ? "2" : "1", supplierId: "s1", supplierName: "City Wholesale", status: "In Transit",
    createdOn: "2026-11-30", expectedOn: "2026-12-01", lines: [], allowedActions: arrived ? ["receive"] : [],
    supplierConfirmation: "Confirmed", paymentStatus: "Awaiting invoice", shipmentStatus: arrived ? "Delivered" : "With carrier",
    statusSource: "Carrier", updatedAt: "2026-12-01T05:00:00Z", inventorySync: "Awaiting receipt",
  } }));
  await page.goto("/#orders/PO-8");
  await expect(page.getByText("With carrier", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Receive goods" })).toHaveCount(0);
  arrived = true;
  await page.clock.runFor(31_000);
  await expect(page.getByText("Delivered", { exact: true })).toBeVisible();
  await expect(page.getByText("Awaiting receipt", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Receive goods" })).toBeVisible();
  expect(commands).toEqual([]);
});

test("receiving exceptions produce a supplier inquiry without posting any stock", async ({ page }) => {
  let commands = 0;
  await page.route(`${api}/session`, (route) => route.fulfill({ json: {
    ...ready, sections: ["orders", "suppliers"], actions: ["receiveOrder"],
  } }));
  await page.route(`${api}/read/order?*`, (route) => route.fulfill({ json: {
    id: "PO-80", version: "1", supplierId: "s1", supplierName: "City Wholesale", status: "In Transit",
    createdOn: "2026-11-30", expectedOn: "2026-12-01", allowedActions: ["receive"],
    claims: [{ id: "CL-1", status: "confirmed", productName: product.name, quantity: 5, unit: "pack", reason: "Broken seal" }],
    lines: [{ id: "line-1", productId: product.id, productName: product.name, sku: product.sku, unit: "pack", ordered: 100, received: 0 }],
  } }));
  await page.route(`${api}/read/supplier?*`, (route) => route.fulfill({ json: {
    id: "s1", version: "1", name: "City Wholesale", contact: "", phone: "+60123456789", email: "", active: true,
  } }));
  await page.route(`${api}/commands/**`, (route) => { commands++; return route.fulfill({ json: { ok: true } }); });
  await page.goto("/#orders/PO-80");
  await page.getByText("Supplier returns and claims", { exact: true }).click();
  await expect(page.getByText("Supplier confirmed", { exact: true })).toBeVisible();
  await expect(page.getByText("Actual refund", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Receive goods" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Received now").fill("80");
  await dialog.getByText("Receiving exceptions", { exact: true }).click();
  await dialog.getByLabel("Damaged quantity", { exact: true }).fill("5");
  await dialog.getByLabel("Exception reason or evidence reference").fill("Broken seal");
  await dialog.getByRole("button", { name: "Confirm received quantities" }).click();
  await expect(dialog.getByLabel("Receiving review draft")).toHaveValue(/Arrived 80 · Accepted 75.*25 pack still due/s);
  await dialog.getByText("Prepare supplier inquiry", { exact: true }).click();
  await expect(dialog.getByLabel("Message draft")).toHaveValue(/PO-80.*Hello City Wholesale.*Quantity: 5 pack/s);
  await dialog.getByLabel("Requested remedy").selectOption("refund");
  await expect(dialog.getByLabel("Message draft")).toHaveValue(/Please arrange a refund/);
  await dialog.getByRole("button", { name: "Add batch" }).click();
  await dialog.getByLabel("Received now").nth(1).fill("10");
  await dialog.getByRole("button", { name: "Confirm received quantities" }).click();
  await expect(dialog.getByLabel("Receiving review draft")).toHaveValue(/Arrived 10 · Accepted 10.*15 pack still due/s);
  expect(commands).toBe(0);
});

test("trading signals show recorded and estimated evidence separately", async ({ page }) => {
  await page.route(`${api}/session`, (route) => route.fulfill({ json: { ...ready, actions: ["viewTradingSignals"] } }));
  await page.route(`${api}/read/tradingSignals?*`, (route) => route.fulfill({ json: pageOf([
    { id: "e1", kind: "sell-out", productId: product.id, productName: product.name, observedOn: "2026-12-01",
      evidence: "The stock ledger confirmed zero available units.", action: "Review replenishment", source: "analytics",
      details: { kind: "sell-out", soldOutAt: "2026-12-01T14:00:00+08:00", durationMinutes: 120, unmetDemand: 7, estimatedLostRevenue: 49, unit: "pack" } },
    { id: "e2", kind: "substitution", productId: product.id, productName: product.name, observedOn: "2026-12-01",
      evidence: "Three comparable windows showed a pattern.", action: "Review stock",
      details: { kind: "substitution", substituteName: "Mill Oats", matchedDays: 3, salesRateRatio: 1.6 } },
  ]) }));
  await page.goto("/#insights/signals");
  await page.getByRole("row").filter({ hasText: "Observed sell-out" }).getByRole("button", { name: /Review evidence/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Actual sell-out time")).toBeVisible();
  await expect(dialog.getByText("Estimated lost revenue").locator("+ dd")).toHaveText(/49\.00/);
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("row").filter({ hasText: "Possible substitution" }).getByRole("button", { name: /Review evidence/ }).click();
  await expect(dialog.getByText("Mill Oats")).toBeVisible();
  await expect(dialog.getByText("Sales rate vs. usual").locator("+ dd")).toHaveText("1.6×");
});

test("write-off detail separates a recorded loss from missing audit metadata", async ({ page }) => {
  await page.route(`${api}/session`, (route) => route.fulfill({ json: ready }));
  const row = { productName: product.name, sku: product.sku, quantity: -2, unit: "pack", date: "2026-12-01", type: "damaged", note: "Broken seal" };
  await page.route(`${api}/read/movements?*`, (route) => route.fulfill({ json: pageOf([
    { ...row, id: "move-1", details: { batchCode: "LOT-X", actor: "Aina", occurredAt: "2026-12-01T14:00:00+08:00", actualLoss: 9.8, correctionReference: "COR-9" } },
    { ...row, id: "move-2" },
  ]) }));
  await page.goto("/#inventory/movements");
  await page.getByRole("button", { name: "Review movement move-1" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("LOT-X")).toBeVisible();
  await expect(dialog.getByText("Recorded inventory loss").locator("+ dd")).toHaveText(/9\.80/);
  await expect(dialog.getByText("COR-9")).toBeVisible();
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Review movement move-2" }).click();
  await expect(dialog.getByText("Recorded inventory loss")).toHaveCount(0);
});
