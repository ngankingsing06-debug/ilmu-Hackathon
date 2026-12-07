import { expect, test } from "@playwright/test";
import { qrModules } from "../src/ui/shop/qr";

/**
 * The customer's path through the shop's own app (grilling-log Q55, pic/v3-customer 01–03), on the judges' sample
 * shop: a recipe kit with one item left out, a single item found by search, one cart, a pickup order and its code.
 * Run with `npm run e2e` against a running server (playwright.config.ts; review 2026-12-07 r1: no end-to-end check before).
 */

// Each test as its own visitor: the shop limits orders per IP per hour, and every local run comes from one address.
// (On Vercel the platform sets x-real-ip itself; a browser's own value never reaches the app there.)
test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-real-ip": `198.51.100.${Math.floor(Math.random() * 250) + 1}` });
});

test("a recipe kit and a single item, one cart, a pickup order with its code", async ({ page }) => {
  // Home: this season's recipes first.
  await page.goto("/shop");
  await expect(page.getByRole("heading", { name: /^For / })).toBeVisible();
  await page.locator("a.shop-hero").click();

  // The kit: leave out what is already at home; the button's count and price follow.
  const add = page.getByRole("button", { name: /^Add \d+ items · RM/ });
  const before = await add.textContent();
  const items = Number(/Add (\d+) items/.exec(before ?? "")?.[1]);
  await page.getByRole("checkbox", { name: /: in the kit$/ }).first().uncheck();
  await expect(add).toHaveText(new RegExp(`^Add ${items - 1} items · RM`));
  await add.click();
  await expect(page).toHaveURL(/\/shop\/cart/);

  // A single item by the placeholder's own example.
  await page.goto("/shop");
  await page.getByRole("searchbox").fill("8-inch tin");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("heading", { name: /match(es)? “8-inch tin”/ })).toBeVisible();
  await page.locator('a[href^="/shop/p/"]').first().click();
  await page.locator('form:has(input[name="productId"]) button[type="submit"]').click();
  await expect(page.getByRole("status").filter({ hasText: "Added to your cart" })).toBeVisible();

  // One cart for both, then pickup at the counter.
  await page.goto("/shop/cart");
  await expect(page.locator(".shop-stepper")).toHaveCount(2);
  await page.getByRole("link", { name: /^Check out · RM/ }).click();
  await page.getByLabel("Name").fill("Juri Satu");
  // A new number each run: one phone may have only one pickup waiting (the shop's own limit).
  const n = String(Date.now()).slice(-7);
  await page.getByLabel("Phone, so the shop can reach you").fill(`012-${n.slice(0, 3)} ${n.slice(3)}`);
  await page.getByRole("button", { name: /^Place order · RM/ }).click();

  // My order: the pickup code, and the order stays on this phone.
  await expect(page).toHaveURL(/\/shop\/order#/);
  await expect(page.getByRole("region", { name: "Pickup code" })).toBeVisible();
  await page.goto("/shop/order");
  await expect(page.getByRole("region", { name: "Pickup code" })).toBeVisible();

  // Q56: alerts only if the customer asks; nothing is asked of the phone before the tap. Refused permission: told how.
  const alerts = page.getByRole("region", { name: "Order alerts" });
  await expect(alerts.getByRole("button", { name: "Tell me when it is ready" })).toBeVisible();
  await expect(alerts).toContainText("Only about this order. No ads.");
  await page.context().clearPermissions();
  await page.evaluate(() => { Object.defineProperty(Notification, "requestPermission", { value: async () => "denied" }); });
  await alerts.getByRole("button", { name: "Tell me when it is ready" }).click();
  await expect(alerts.getByRole("status")).toContainText("Notifications are blocked for this shop on this phone");

  // Cancel, so the items go back on the shelf: every run used to hold more stock until the kit could not be ordered
  // (counter-QR review r1).
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "I can't come · cancel order" }).click();
  await expect(page.getByText("Pickup · Cancelled")).toBeVisible();
});

test("a search in Chinese or Malay finds the English-named items", async ({ page }) => {
  for (const q of ["面粉", "8 寸模", "tepung", "loyang 8 inci"]) {
    await page.goto(`/shop?q=${encodeURIComponent(q)}`);
    await expect(page.getByRole("heading", { name: /match(es)? “/ }), q).not.toHaveText(/^0 /);
    await expect(page.locator('a[href^="/shop/p/"]').first(), q).toBeVisible();
  }
});

test("a link that leads nowhere stays in the shop", async ({ page }) => {
  for (const path of ["/shop/p/99999999", "/shop/no-such-page", "/shop/kit/99999999/old"]) {
    const answer = await page.goto(path);
    expect(answer?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { name: "Not in the shop" }), path).toBeVisible();
    await expect(page.getByText("Owner workspace"), path).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Go to the shop" }), path).toBeVisible();
  }
});

test("installs as the shop, opening the shop", async ({ page, request }) => {
  await page.goto("/shop");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBe("/shop/manifest.webmanifest");
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ start_url: "/shop", scope: "/shop", display: "standalone" });
});

test("every tap target is at least 48px tall, with a full cart and at checkout too", async ({ page }) => {
  // A kit and an item in the cart first (review 2026-12-07 r2: the empty cart hid its small "change" link).
  await page.goto("/shop/kit/1");
  await page.getByRole("button", { name: /^Add \d+ items · RM/ }).click();
  await page.goto("/shop?q=8-inch%20tin");
  await page.locator('a[href^="/shop/p/"]').first().click();
  await page.locator('form:has(input[name="productId"]) button[type="submit"]').click();
  const small: string[] = [];
  for (const path of ["/shop", "/shop/recipes", "/shop/kit/1", "/shop/browse", "/shop/browse?side=bakeware", "/shop/browse?shelf=Tins%20and%20trays", "/shop/p/18", "/shop/cart", "/shop/checkout", "/shop/order", "/shop/terms", "/shop?q=nothing-like-this", "/shop/poster", "/shop/poster?layout=cards"]) {
    await page.goto(path);
    const found = await page.locator("main.shop a:visible, main.shop button:visible, main.shop label:visible").evaluateAll((els) =>
      els.map((e) => ({ text: (e.textContent ?? e.getAttribute("aria-label") ?? "").trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) })).filter((x) => x.h > 0 && x.h < 48));
    small.push(...found.map((x) => `${path} "${x.text}" ${x.h}px`));
  }
  expect(small).toEqual([]);
});

test("the counter QR: a permanent address that opens the shop, and a poster to print (grilling-log Q59)", async ({ page, request }) => {
  const res = await request.get("/qr", { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers()["location"]).toBe("/shop");
  expect(res.headers()["cache-control"]).toBe("no-store");
  await page.goto("/qr");
  await expect(page).toHaveURL(/\/shop$/);
  const origin = new URL(page.url()).origin;

  await page.goto("/shop/poster");
  const sheet = page.locator(".poster-a4");
  await expect(sheet).toContainText("Order on your phone,");
  await expect(sheet).toContainText("扫码下单，到柜台取货");
  await expect(sheet).toContainText("Imbas untuk buat pesanan, ambil di kaunter");
  await expect(sheet.locator(".poster-url")).toHaveText(/\/qr$/);
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
  // The printed code is the code of this shop's /qr (review r1: no test looked at what the code holds). The encoder
  // itself was checked by decoding with OpenCV (research/2026-12-07-qr-library.md).
  expect(await sheet.locator("svg.poster-qr path").getAttribute("d")).toBe(qrModules(`${origin}/qr`).path);
  // The code at its full size, and the phone page does not scroll sideways.
  const qrShare = await sheet.evaluate((el) => el.querySelector("svg")!.getBoundingClientRect().width / el.getBoundingClientRect().width);
  expect(qrShare).toBeGreaterThanOrEqual(0.4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // On paper: only the sheet, one A4 page, every word at least 8 mm from each edge a printer cannot reach (review r1:
  // the last line was 1.1 mm from the bottom; r2: cards 6.6 mm at the sides) and none cut short with "…" (r2), also with
  // a long shop name.
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
  const onPaper = () => page.locator(".poster-sheet").evaluate((sheet) => {
    const box = sheet.getBoundingClientRect();
    const mm = box.width / 210;
    const words = [...sheet.querySelectorAll("p, h2, li, svg")].map((w) => w.getBoundingClientRect());
    return {
      width: Math.round(box.width),
      edge: Math.min(...words.flatMap((w) => [w.top - box.top, box.bottom - w.bottom, w.left - box.left, box.right - w.right])) / mm,
      cut: [...sheet.querySelectorAll("p, h2")].filter((w) => w.scrollHeight > w.clientHeight + 1).map((w) => w.textContent),
    };
  });
  const longName = "Kedai Bekalan Bakeri dan Peralatan Kek Seri Petaling Jaya";
  const pages = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)?.length;
  for (const layout of ["", "?layout=cards"]) {
    if (layout) {
      await page.emulateMedia({ media: "screen" });
      await page.goto(`/shop/poster${layout}`);
      await expect(page.locator(".poster-card .poster-qr")).toHaveCount(4);
      await page.emulateMedia({ media: "print" });
    }
    for (const name of [null, longName]) {
      if (name) await page.locator(".poster-sheet .poster-shop").evaluateAll((els, n) => els.forEach((el) => { el.textContent = n; }), name);
      await expect.poll(async () => (await onPaper()).cut, { message: `nothing cut: ${layout} ${name}` }).toEqual([]);
      const paper = await onPaper();
      expect(paper.width).toBe(794); // 210 mm at 96 px per inch
      expect(paper.edge, `clear of the edge: ${layout} ${name}`).toBeGreaterThanOrEqual(8);
    }
    expect(pages(await page.pdf({ preferCSSPageSize: true, printBackground: true })), `one page: ${layout}`).toBe(1);
  }
});

test("a pasted or kept link to no order never traps the customer (review q56-q57 r2 R2-2)", async ({ page }) => {
  const missing = "y".repeat(43);
  // Pasted: checked with the shop first, so nothing is kept and the form stays.
  await page.goto("/shop/order");
  await page.getByLabel("Have your order link? Paste it here").fill(`https://shop.example/shop/order#${missing}`);
  await page.getByRole("button", { name: "Open my order" }).click();
  await expect(page.locator(".shop-error[role=alert]")).toHaveText("This link does not open an order");
  expect(await page.evaluate((token) => Object.values(localStorage).includes(token), missing)).toBe(false);
  // Kept on the phone from before: told once, with a way out, and forgotten on the next visit. (From another page
  // first: a change of the # alone does not load the page again.)
  await page.goto("/shop");
  await page.goto(`/shop/order#${missing}`);
  await expect(page.locator("p.strong[role=alert]")).toHaveText("This link does not open an order");
  expect(await page.evaluate((token) => Object.values(localStorage).includes(token), missing)).toBe(false);
  await expect(page.getByRole("button", { name: "Open my order" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to the shop" })).toBeVisible();
  await page.goto("/shop");
  await page.goto("/shop/order");
  await expect(page.getByText("No order on this phone yet")).toBeVisible();
});
