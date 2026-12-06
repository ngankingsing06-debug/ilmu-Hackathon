import { expect, test, type Page } from "@playwright/test";
import { enterAs } from "./enter";

/**
 * The paths a judge walks (spec Seam 2), each in a fresh browser, so each gets its own sample shop
 * (demo-store.ts sandboxes). Regression net for the review findings named in each title.
 */

const flour = "Baker's Choice Cake Flour 1 kg";
const butter = "Dairy Segar Unsalted Butter 250 g";
const cream = "Dairy Segar Whipping Cream 1 L";
const chocolate = "Cocoa House Dark Chocolate 500 g";

const enterAsStaff = (page: Page) => enterAs(page, "staff");
const enterAsOwner = (page: Page) => enterAs(page, "owner");

async function flourToCheck(page: Page) {
  await page.goto("/staff/receive/tepung-maju");
  await page.getByRole("button", { name: "Start manual count" }).click();
  await page.getByRole("button", { name: /^24.*arrived$/ }).click();
  await page.getByRole("button", { name: "Next · inspect packaging" }).click();
  await page.getByRole("button", { name: "Next · check each item" }).click();
  await expect(page.getByRole("heading", { name: "Check each item" })).toBeVisible();
}

async function rejectTwoFlourPacks(page: Page) {
  await page.getByRole("button", { name: "Reject some", exact: true }).click();
  await page.getByRole("button", { name: `One more ${flour} to reject` }).click();
  await page.getByRole("button", { name: /^Reject 2/ }).click();
}

async function setExpiry(page: Page, sku: string, date: string) {
  await page.getByLabel(`Type the date for ${sku}`).fill(date);
  await page.getByRole("button", { name: "Set", exact: true }).click();
}

test("Shelf check: Undo takes the change back, nothing is saved (r1 I1)", async ({ page }) => {
  await enterAsStaff(page);
  await page.getByRole("link", { name: "Open shelf check" }).click();
  await page.getByRole("button", { name: `One less ${flour}` }).click();
  await page.getByRole("button", { name: "Shelf gap" }).click();
  await page.getByRole("button", { name: "Done · 1 change" }).click();
  await expect(page.getByRole("button", { name: `One more ${flour}` })).toBeDisabled();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.goto("/staff");
  await expect(page.getByText("Done for today")).toHaveCount(0);
});

test("Shelf check: reloading inside the Undo window still saves it (r2 I-A)", async ({ page }) => {
  await enterAsStaff(page);
  await page.getByRole("link", { name: "Open shelf check" }).click();
  await page.getByRole("button", { name: "Done · as planned" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.reload();
  await page.goto("/staff");
  await expect(page.getByText("Done for today")).toBeVisible();
});

test("Throw away: Staff see no quantity; the Waste reaches the Owner with its reason (Q27, r2 I-B)", async ({ page }) => {
  await enterAsStaff(page);
  const home = await page.locator("main").innerText();
  expect(home).not.toMatch(/\d+(\.\d+)?\s*(l|kg|pcs)?\s+left/);
  const group = page.getByRole("group", { name: /^Throw away / });
  // One button per lot: "Throw away Cream, expires 3 Dec" (r5, handoff 3).
  await page.getByRole("button", { name: /^Throw away [A-Za-z].*, / }).first().click();
  const name = (await group.getAttribute("aria-label"))!.replace("Throw away ", "").split(",")[0]!;
  // The lot has not expired yet: "Expired" is not offered (r6 nit 3).
  await expect(group.getByRole("button", { name: "Expired" })).toHaveCount(0);
  await page.getByRole("button", { name: "Spoiled in shop" }).click();
  await page.getByRole("button", { name: /^Throw away \d/ }).click();
  await expect(page.getByText(`Thrown away · ${name}`)).toBeVisible();
  // After the Undo window the row says it is done (r5 nit 1).
  await expect(page.getByRole("status").filter({ hasText: "Thrown away · Spoiled in shop" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("link", { name: "Today" }).first().click();
  await enterAsOwner(page);
  await expect(page.getByText("1 product thrown away")).toBeVisible(); // Owner Today sums the Waste (pic/04)
});

test("Receiving flour end to end: reject 2, back to driver, Owner sees the return; no price on Staff screens", async ({ page }) => {
  await enterAsStaff(page);
  await flourToCheck(page);
  await rejectTwoFlourPacks(page);
  await expect(page.getByText("Rejected 2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next · expiry labels" })).toBeEnabled({ timeout: 10_000 });
  await page.getByRole("button", { name: "Next · expiry labels" }).click();
  await setExpiry(page, flour, "2027-04-30");
  await page.getByRole("button", { name: "Next · confirm" }).click();
  await page.getByRole("button", { name: "Back to driver" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Delivery checked")).toBeVisible();
  await page.screenshot({ path: "test-results/receive-done.png" });

  await page.goto("/staff");
  expect(await page.content()).not.toMatch(/\bRM\b/);

  await enterAsOwner(page);
  await page.locator(".dashboard-activity summary").filter({ hasText: "Returned on delivery" }).click();
  await expect(page.getByText(/Cake Flour 1 kg × 2/)).toBeVisible();
  // The loop closes on What to buy: the rejected eggs are said not to be in stock (r5).
  await page.goto("/owner/buy");
  await expect(page.getByText(/2 rejected at receiving today · not counted in stock|Rejected at receiving today/).first()).toBeVisible();
});

test("Shelf check: the reason Staff pick for a change reaches Owner Today (r5 I-F, handoff 9)", async ({ page }) => {
  await enterAsStaff(page);
  await page.getByRole("link", { name: "Open shelf check" }).click();
  await page.getByRole("button", { name: `One less ${flour}` }).click();
  await page.getByRole("button", { name: "Misplaced stock" }).click();
  await page.getByRole("button", { name: "Done · 1 change" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).first().click(); // leaving commits at once
  await expect(page.getByText("Done for today. Thank you!")).toBeVisible();

  await enterAsOwner(page);
  const changes = page.getByRole("region", { name: "Shelf count differences" });
  await expect(changes).toBeVisible();
  await expect(changes.getByText(flour)).toBeVisible();
  await expect(changes.getByText(/Misplaced stock · /)).toBeVisible();
});

test("Receiving: reloading inside a decision's Undo window keeps the decision (r2 I-A)", async ({ page }) => {
  await enterAsStaff(page);
  await flourToCheck(page);
  await rejectTwoFlourPacks(page);
  await expect(page.getByText("Rejected 2", { exact: true })).toBeVisible();
  await page.reload();
  const decided = page.getByText("Rejected 2", { exact: true });
  const expiry = page.getByRole("region", { name: `Expiry date of ${flour}` }).getByText(`${flour} · 22`);
  await expect(decided.or(expiry).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Reject 2/ })).toHaveCount(0);
});

test("A first-time judge: Today's main button → What to buy → Quotes tells the story without importing (review r3, I1)", async ({ page }) => {
  await enterAsOwner(page);
  await page.getByRole("link", { name: /Review replenishment/ }).click();
  await expect(page.getByRole("heading", { name: "Tomorrow's replenishment plan" })).toBeVisible();
  await page.getByRole("link", { name: /Next · what to buy/ }).click();
  await expect(page.getByRole("heading", { name: "What to buy" })).toBeVisible();
  await expect(page.locator(".total-bar .chip")).toHaveText("RM 567.00");
  await page.getByRole("link", { name: /Next · compare quotes/ }).click();
  await expect(page.getByRole("heading", { name: "Compare quotes" })).toBeVisible();
  await expect(page.locator(".quotes-summary")).toContainText("RM 568.60");
  await expect(page.locator(".quotes-summary")).toContainText("RM 7.20");
  await page.screenshot({ path: "test-results/judge-quotes.png", fullPage: true });
});

test("Owner evening: POS upload → Sell-out → plan → buy → messages → confirm sheet → Mark as sent → Tracking (spec path 3)", async ({ page }) => {
  test.setTimeout(150_000);
  await enterAsStaff(page);
  await page.goto("/staff/receive/dairy-segar");
  await page.getByRole("button", { name: "Start manual count" }).click();
  await page.getByRole("button", { name: /^12.*arrived$/ }).click();
  await page.getByRole("button", { name: "Next · inspect packaging" }).click();
  await page.getByRole("button", { name: "Next · check each item" }).click();
  await page.getByRole("button", { name: /^Accept all 12/ }).click();
  await page.getByRole("button", { name: "Next · expiry labels" }).click();
  await setExpiry(page, cream, "2026-12-06");
  await page.getByRole("button", { name: "Next · confirm" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByText("Delivery checked")).toBeVisible();

  await enterAsOwner(page);
  await page.goto("/owner/workspace");
  const stock = (name: string) => page.locator(".catalog-item").filter({ has: page.getByRole("heading", { name, exact: true }) }).locator("dt", { hasText: "On hand" }).locator("xpath=following-sibling::dd");
  // The demo shop opens with today's sales in (review 2026-12-04 r3, I1).
  await expect(stock(cream)).toHaveText("36");
  await expect(stock(flour)).toHaveText("60");
  await page.goto("/owner");
  await expect(page.getByText("POS synced")).toBeVisible();
  // A file that is not a POS export is refused in words; the numbers stay hidden.
  await page.locator('input[type="file"]').setInputFiles({ name: "wrong.csv", mimeType: "text/csv", buffer: Buffer.from("name,amount\nx,1\n") });
  await expect(page.getByRole("alert").filter({ hasText: "missing the columns" })).toBeVisible();
  // It offers to say which column is which; this file has no sales in it, so leave it.
  await page.getByRole("form", { name: "Which column is which" }).getByRole("button", { name: "Cancel" }).click();
  // Today's sales are in at open (the sample export's button is gone once synced), and today's export can
  // be uploaded again (handoff 10).
  await expect(page.getByText("POS synced")).toBeVisible();
  await expect(page.locator(".dashboard-kpis").getByText("216", { exact: true })).toBeVisible();
  await expect(page.getByText("Upload again")).toBeVisible();
  await page.screenshot({ path: "test-results/owner-1-today.png", fullPage: true });
  await page.goto("/owner/workspace");
  await expect(stock(flour)).toHaveText("60");
  await page.goto("/owner");
  const extra = {
    name: "one-more-sale.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`receipt_id,sold_at,product,quantity,unit_price\nLOOP-1,2026-11-30T09:15:00+08:00,${flour},1,7.90\n`),
  };
  const upload = page.locator('input[type="file"]');
  await upload.setInputFiles(extra);
  await expect(page.getByRole("status", { name: "Last POS upload" })).toContainText("1 receipt imported");
  await upload.setInputFiles(extra);
  await expect(page.getByRole("status", { name: "Last POS upload" })).toContainText("1 receipt was already in");
  await page.goto("/owner/workspace");
  await expect(stock(flour)).toHaveText("59");
  await page.goto("/owner/workspace?view=actions");
  await expect(page.getByText("Near expiry", { exact: true }).first()).toBeVisible();
  await page.goto("/owner");

  await page.locator(".dashboard-sellouts summary").click();
  await page.getByRole("link", { name: /Baker.s Choice Cake Flour/ }).click();
  await expect(page.getByText("Estimated real demand")).toBeVisible();
  await page.getByText("View calculation", { exact: true }).click();
  await expect(page.getByText("= 38 ÷")).toBeVisible();
  await page.screenshot({ path: "test-results/owner-2-sell-out.png", fullPage: true });

  await page.goto("/owner/replenishment");
  await page.getByRole("button", { name: `One less ${chocolate}` }).click();
  await expect(page.getByText(/You changed 45 → 44 · Expected demand: 44 selling packs/)).toBeVisible();
  await page.screenshot({ path: "test-results/owner-3-plan.png", fullPage: true });
  await page.getByRole("link", { name: /Next · what to buy/ }).click();

  await expect(page.getByRole("heading", { name: "What to buy" })).toBeVisible();
  const total = page.locator(".total-bar .chip");
  const before = await total.textContent();
  await page.getByRole("button", { name: `One more ${butter} cases` }).click();
  await expect(total).not.toHaveText(before!);
  await expect(page.getByText(/you changed \d+ → \d+/)).toBeVisible();
  // Mill House flour stays on the contract Supplier's order (Kilang Tepung Maju), as in the demo story.
  await page.screenshot({ path: "test-results/owner-4-buy.png", fullPage: true });
  await page.getByRole("link", { name: /Next · compare quotes/ }).click();

  await expect(page.getByRole("heading", { name: "Compare quotes" })).toBeVisible();
  // The AI Purchasing Assistant: counter-offer decided by code → the Supplier's reply read → accepted.
  // The phone shows one item at a time: go to the item with room to negotiate.
  const draftCounter = page.getByRole("button", { name: /Draft the counter-offer/ });
  for (let i = 0; i < 5 && !(await draftCounter.isVisible()); i++) await page.getByRole("button", { name: /Next item/ }).click();
  await draftCounter.click();
  await expect(page.getByRole("heading", { name: /Negotiation: Cocoa House Dark Chocolate/ })).toBeVisible();
  await page.getByRole("button", { name: /Mark as sent/ }).click();
  await page.getByRole("link", { name: /Paste their reply/ }).click();
  await page.getByRole("button", { name: /Use the demo's reply/ }).click();
  await page.getByRole("button", { name: "Read it" }).click();
  await expect(page.getByRole("button", { name: "Save quote" })).toBeVisible();
  await page.screenshot({ path: "test-results/owner-4b-reply.png", fullPage: true });
  await page.getByRole("button", { name: "Save quote" }).click();
  await page.getByRole("button", { name: "Accept RM 17.30" }).click();
  await page.getByRole("link", { name: /Back to quotes/ }).click();
  await expect(page.getByRole("heading", { name: "Compare quotes" })).toBeVisible();
  for (let i = 0; i < 5 && (await page.getByRole("button", { name: /Next item/ }).isVisible()); i++) await page.getByRole("button", { name: /Next item/ }).click();
  await page.getByRole("button", { name: /Next · messages/ }).click();
  await expect(page.getByRole("heading", { name: "Messages to send" })).toBeVisible();
  const texts = await page.locator("textarea.msg-text").evaluateAll((els) => els.map((e) => (e as HTMLTextAreaElement).value));
  expect(texts.some((t) => t.includes("As agreed today: Cocoa House Dark Chocolate 500 g at RM 17.30 each."))).toBe(true);

  await expect(page.getByRole("heading", { name: "Messages to send" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Order · Kilang Tepung Maju" })).toBeVisible();
  await expect(page.getByText("Contract supplier · no price talk")).toBeVisible();
  await page.screenshot({ path: "test-results/owner-5-messages.png", fullPage: true });
  const send = page.getByRole("button", { name: /^Send \d+ messages$/ });
  const count = Number((await send.textContent())!.match(/\d+/)![0]);
  await send.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // The sheet has no default button: tapping outside is "Not now", and nothing was sent.
  await page.getByTestId("sheet-backdrop").click({ position: { x: 10, y: 10 } });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await send.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(send).toBeFocused();

  await send.click();
  await page.screenshot({ path: "test-results/owner-6-confirm.png" });
  await page.getByRole("button", { name: `Show message 1 of ${count}` }).click();
  await page.getByText("The WhatsApp link (not opened in the demo)", { exact: true }).click();
  await expect(page.getByText(/^https:\/\/wa\.me\//)).toBeVisible();
  const tracking = await page.context().newPage();
  await tracking.goto("/owner/orders");
  await expect(tracking.getByText(/^0 sent tonight/)).toBeVisible();
  await tracking.close();
  let skipped = false;
  for (let i = 1; i <= count; i++) {
    const caption = page.getByText(`Message ${i} of ${count}`);
    await expect(caption).toBeVisible();
    const skip = !skipped && !(await caption.textContent())?.includes("Kilang Tepung Maju");
    await page.getByRole("button", { name: skip ? "Skip this one" : "Mark as sent" }).click();
    if (skip) skipped = true;
  }
  await page.waitForURL("**/owner/orders");
  await expect(page.getByText(`${count - 1} sent tonight · 1 skipped`)).toBeVisible();
  await page.getByRole("button", { name: "Agreed" }).first().click();
  await expect(page.getByText(/Supplier said: Agreed/)).toBeVisible();
  await page.screenshot({ path: "test-results/owner-7-tracking.png", fullPage: true });

  // The skipped one waits in Messages as "Not sent".
  await page.goto("/owner/messages");
  await expect(page.getByText("Not sent", { exact: true })).toBeVisible();

  // Every message handled: Today's evening card wraps up (r5).
  await page.goto("/owner");
  await expect(page.getByText("Messages done · tomorrow is set")).toBeVisible();
  await expect(page.getByText(`${count - 1} message${count - 1 === 1 ? "" : "s"} sent`, { exact: true })).toBeVisible();
  await expect(page.getByText("1 skipped, still in Messages", { exact: true })).toBeVisible();

  await enterAsStaff(page);
  await flourToCheck(page);
  await rejectTwoFlourPacks(page);
  await page.getByRole("button", { name: "Next · expiry labels" }).click();
  await setExpiry(page, flour, "2027-04-30");
  await page.getByRole("button", { name: "Next · confirm" }).click();
  await page.getByRole("button", { name: "Back to driver" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByText("Delivery checked")).toBeVisible();
  await page.goto("/staff");
  await page.getByRole("button", { name: /Throw away Dairy Segar Whipping Cream/ }).first().click();
  await page.getByRole("button", { name: "Dropped" }).click();
  await page.getByRole("button", { name: /^Throw away \d/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Thrown away · Dropped" })).toBeVisible({ timeout: 20_000 });
  await enterAsOwner(page);
  await page.goto("/owner/workspace");
  await expect(stock(flour)).toHaveText("81");
  await page.goto("/owner/orders");
  await expect(page.getByText(/Cake Flour 1 kg × 2/).first()).toBeVisible();
  const flourOrder = page.getByRole("region", { name: /^PO-.*Kilang Tepung Maju/ });
  await flourOrder.getByText("Record monthly terms", { exact: true }).click();
  await flourOrder.getByLabel("Payment due date").fill("2026-12-31");
  await flourOrder.getByRole("button", { name: "Save monthly terms" }).click();
  await expect(flourOrder.getByText("Monthly terms", { exact: true })).toBeVisible();
  await expect(flourOrder.getByText(/Payment due.*Dec/)).toBeVisible();
  // Tonight's Kilang order is Mill House flour (the demo story since review 2026-12-04 r2, N4); the morning's
  // Kilang delivery brought Baker's Choice, so this order is not received yet and is paid later.
  await page.goto("/owner/workspace?view=reports");
  await page.getByText("View purchase details", { exact: true }).click();
  await page.getByText("View waste details", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Purchasing report" }).getByRole("row").filter({ hasText: /Kilang Tepung Maju/ }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Waste and loss" }).getByText(cream)).toBeVisible();
});

test("Orders sent before the Supplier answers: the reply next morning is accepted and nothing is ordered twice (review r5, R5-2)", async ({ page }) => {
  await enterAsOwner(page);
  await page.goto("/owner/quotes");
  await expect(page.getByRole("heading", { name: "Compare quotes" })).toBeVisible();
  const draftCounter = page.getByRole("button", { name: /Draft the counter-offer/ });
  for (let i = 0; i < 5 && !(await draftCounter.isVisible()); i++) await page.getByRole("button", { name: /Next item/ }).click();
  await draftCounter.click();
  await expect(page.getByRole("heading", { name: /Negotiation: Cocoa House Dark Chocolate/ })).toBeVisible();
  const negotiation = page.url();
  await page.getByRole("button", { name: /Mark as sent/ }).click();
  await expect(page.getByRole("link", { name: /Paste their reply/ })).toBeVisible();

  // No answer yet: tonight's orders go out at the price list.
  await page.goto("/owner/quotes");
  for (let i = 0; i < 5 && (await page.getByRole("button", { name: /Next item/ }).isVisible()); i++) await page.getByRole("button", { name: /Next item/ }).click();
  await page.getByRole("button", { name: /Next · messages/ }).click();
  await expect(page.getByRole("heading", { name: "Messages to send" })).toBeVisible();
  const send = page.getByRole("button", { name: /^Send \d+ messages$/ });
  const count = Number((await send.textContent())!.match(/\d+/)![0]);
  await send.click();
  await page.getByRole("button", { name: `Show message 1 of ${count}` }).click();
  for (let i = 1; i <= count; i++) {
    await expect(page.getByText(`Message ${i} of ${count}`)).toBeVisible();
    await page.getByRole("button", { name: "Mark as sent" }).click();
  }
  await page.waitForURL("**/owner/orders");
  await expect(page.getByText(`${count} sent tonight`)).toBeVisible();

  // Next morning Penang answers RM 17.30; the Owner accepts.
  await page.goto(negotiation);
  await page.getByRole("link", { name: /Paste their reply/ }).click();
  await page.getByRole("button", { name: /Use the demo's reply/ }).click();
  await page.getByRole("button", { name: "Read it" }).click();
  await page.getByRole("button", { name: "Save quote" }).click();
  await page.getByRole("button", { name: "Accept RM 17.30" }).click();
  await expect(page.getByText("Agreed RM 17.30")).toBeVisible();

  // The sent orders already cover tonight's need: no second set of orders to send.
  await page.goto("/owner/quotes");
  await expect(page.getByRole("heading", { name: `Tonight's ${count} orders went out at 9:00 pm` })).toBeVisible();
  await expect(page.getByText(/a change here orders nothing more/)).toBeVisible();
  await page.goto("/owner/messages");
  await expect(page.getByText(/^Order · /)).toHaveCount(0);
});

test("Each browser has its own sample shop: one judge's receiving and Reset leave another's alone (r2 I-D)", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await enterAsStaff(a);
  await enterAsStaff(b);

  await flourToCheck(a); // Only A has an open flour delivery
  await a.goto("/staff/receive");
  await expect(a.getByText("Draft · continue")).toBeVisible();
  await b.goto("/staff/receive");
  await expect(b.getByText("Draft · continue")).toHaveCount(0);

  await flourToCheck(b);
  await a.getByRole("button", { name: "Reset now" }).click();
  await a.waitForURL("/");
  await b.goto("/staff/receive");
  await expect(b.getByText("Draft · continue")).toBeVisible();
  await a.context().close(); // open pages send heartbeats and keep their places (r6 I-1)
  await b.context().close();
});

test("Receiving: count a different quantity, remove an item and enter its expiry date manually", async ({ page }) => {
  await enterAsStaff(page);
  await page.goto("/staff/receive/dairy-segar");
  await page.getByRole("button", { name: "Start manual count" }).click();
  await page.getByRole("button", { name: "Add another item" }).click();
  await page.getByLabel("Item", { exact: true }).selectOption(flour);
  await page.getByLabel("How many arrived?").fill("3");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: `Remove ${flour}: not on this delivery` }).click();
  await page.getByRole("button", { name: "Other quantity" }).click();
  await page.getByLabel(`How much ${cream} really arrived`).fill("10");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.getByRole("button", { name: /^10.*arrived · change$/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next · inspect packaging" }).click();
  await page.getByRole("button", { name: "Next · check each item" }).click();
  await page.getByRole("button", { name: /^Accept all 10/ }).click();
  await page.getByRole("button", { name: "Next · expiry labels" }).click({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Next · confirm" })).toBeDisabled();
  await setExpiry(page, cream, "2026-12-06");
  await page.getByRole("button", { name: "Next · confirm" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Delivery checked")).toBeVisible();
  await expect(page.getByText(/Whipping Cream 1 L: 10.*expires/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Next delivery" })).toBeVisible();
});

test("Throw away: reloading inside the Undo window still shows the row as thrown away (r6 nit 2)", async ({ page }) => {
  await enterAsStaff(page);
  await page.getByRole("button", { name: /^Throw away [A-Za-z].*, / }).first().click();
  await page.getByRole("button", { name: "Dropped" }).click();
  await page.getByRole("button", { name: /^Throw away \d/ }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "Thrown away · Dropped" })).toBeVisible({ timeout: 20_000 });
});

test("Owner imports a POS export with the shop's own column names, DD/MM/YYYY dates and semicolons (handoff 11–12)", async ({ page }) => {
  await enterAsOwner(page);
  const csv = ["No Resit;Tarikh;Masa;Barang;Kuantiti;Jumlah (RM)", `T-001;30/11/2026;09:15;${flour};2;RM15.80`, `T-002;30/11/2026;3:05 PM;${chocolate};1;RM21.90`, ""].join("\n");
  await page.locator('input[type="file"]').setInputFiles({ name: "pos-kedai.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  const form = page.getByRole("form", { name: "Which column is which" });
  await expect(form).toBeVisible();
  const selects = form.locator("select");
  for (const [i, header] of ["Tarikh", "Masa", "No Resit", "Barang", "Kuantiti", "Jumlah (RM)"].entries()) await selects.nth(i).selectOption(header);
  await form.getByRole("button", { name: "Total of the line" }).click();
  await form.getByRole("button", { name: "30/11/2026 (day first)" }).click();
  await form.getByRole("button", { name: "Import with these columns" }).click();
  await expect(page.getByRole("status", { name: "Last POS upload" })).toContainText("2 receipts imported");
  await expect(page.getByText("POS synced")).toBeVisible();
  await expect(page.getByText("This shop's columns: No Resit, Tarikh, Masa, Barang, Kuantiti, Jumlah (RM).")).toBeVisible();

  // The next upload uses the saved columns; a receipt changed in the POS since is pointed out.
  const changed = csv.replace(`${flour};2;RM15.80`, `${flour};3;RM23.70`);
  await page.locator('input[type="file"]').setInputFiles({ name: "pos-kedai.csv", mimeType: "text/csv", buffer: Buffer.from(changed) });
  await expect(page.getByText("1 receipt changed in the POS since it was imported")).toBeVisible();
});

test("A judge who opens the Owner first can play the staff's morning and see the loop (r4 I-D)", async ({ page }) => {
  await enterAsOwner(page);
  await page.getByText("Demo tools", { exact: true }).click();
  await expect(page.getByText("The morning hasn't happened yet")).toBeVisible();
  await page.getByRole("button", { name: "Play the staff's morning for me" }).click();
  await expect(page.getByRole("region", { name: `Return to send: ${flour}` })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Cake Flour 1 kg × 2/).first()).toBeVisible();
  await expect(page.getByText("The morning hasn't happened yet")).toHaveCount(0);
  await page.screenshot({ path: "test-results/owner-after-morning.png", fullPage: true });
});
