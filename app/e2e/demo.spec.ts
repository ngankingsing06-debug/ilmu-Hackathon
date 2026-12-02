import { expect, test, type Page } from "@playwright/test";
import { enterAs } from "./enter";

/**
 * The paths a judge walks (spec Seam 2), each in a fresh browser, so each gets its own sample bakery
 * (demo-store.ts sandboxes). Regression net for the review findings named in each title.
 */

const enterAsStaff = (page: Page) => enterAs(page, "staff");
const enterAsOwner = (page: Page) => enterAs(page, "owner");

/** Eggs from Ladang Telur up to the check step: invoice sample, then the cracked-eggs photo. */
async function eggsToCheck(page: Page) {
  await page.goto("/staff/receive/ladang-telur");
  await page.locator(".sample", { hasText: "Invoice" }).first().click();
  await expect(page.getByText("Invoice read")).toBeVisible();
  await page.getByRole("button", { name: "Next · photograph goods" }).click();
  await page.locator(".sample", { hasText: "cracked eggs" }).first().click();
  await expect(page.getByText("Ready").first()).toBeVisible();
  await page.getByRole("button", { name: "Next · check each item" }).click();
  await expect(page.getByText("Check each item")).toBeVisible();
}

test("Bake Plan: Undo takes the change back, nothing is saved (r1 I1)", async ({ page }) => {
  await enterAsStaff(page);
  await page.getByRole("link", { name: "Open bake plan" }).click();
  await page.getByRole("button", { name: "One less Kaya roll" }).click();
  await page.getByRole("button", { name: "Ran out" }).click();
  await page.getByRole("button", { name: "Done · 1 change" }).click();
  await expect(page.getByRole("button", { name: "One more Kaya roll" })).toBeDisabled();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.goto("/staff");
  await expect(page.getByText("Done for today")).toHaveCount(0);
});

test("Bake Plan: reloading inside the Undo window still saves it (r2 I-A)", async ({ page }) => {
  await enterAsStaff(page);
  await page.getByRole("link", { name: "Open bake plan" }).click();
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
  await page.getByRole("button", { name: /^Throw away \D+, / }).first().click();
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
  await expect(page.getByText("1 ingredient thrown away")).toBeVisible(); // Owner Today sums the Waste (pic/04)
});

test("Receiving eggs end to end: reject 6, back to driver, Owner sees the return; no price on Staff screens", async ({ page }) => {
  await enterAsStaff(page);
  await eggsToCheck(page);
  await page.getByRole("button", { name: "Reject 6" }).click();
  await expect(page.getByText("Rejected 6 eggs")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next · expiry labels" })).toBeEnabled({ timeout: 10_000 });
  await page.getByRole("button", { name: "Next · expiry labels" }).click();
  await page.getByRole("button", { name: "No date on it" }).click();
  await page.getByRole("button", { name: "Next · confirm" }).click();
  await page.getByRole("button", { name: "Back to driver" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Delivery checked")).toBeVisible();
  await page.screenshot({ path: "test-results/receive-done.png" });

  await page.goto("/staff");
  expect(await page.content()).not.toMatch(/\bRM\b/);

  await enterAsOwner(page);
  await expect(page.getByText(/Eggs × 6/)).toBeVisible();
  // The loop closes on What to buy: the rejected eggs are said not to be in stock (r5).
  await page.goto("/owner/buy");
  await expect(page.getByText(/6 rejected at receiving today · not counted in stock|Rejected at receiving today/).first()).toBeVisible();
});

test("Bake Plan: the reason Staff pick for a change reaches Owner Today (r5 I-F, handoff 9)", async ({ page }) => {
  await enterAsStaff(page);
  await page.getByRole("link", { name: "Open bake plan" }).click();
  await page.getByRole("button", { name: "One less Kaya roll" }).click();
  await page.getByRole("button", { name: "Machine" }).click();
  await page.getByRole("button", { name: "Done · 1 change" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.getByRole("link", { name: "Today" }).first().click(); // leaving commits at once
  await expect(page.getByText("Done for today. Thank you!")).toBeVisible();

  await enterAsOwner(page);
  const changes = page.getByRole("region", { name: "Staff changes" });
  await expect(changes).toBeVisible();
  await expect(changes.getByText("Kaya roll")).toBeVisible();
  await expect(changes.getByText(/Machine · /)).toBeVisible();
});

test("Receiving: reloading inside a decision's Undo window keeps the decision (r2 I-A)", async ({ page }) => {
  await enterAsStaff(page);
  await eggsToCheck(page);
  await page.getByRole("button", { name: "Reject 6" }).click();
  await expect(page.getByText("Rejected 6 eggs")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Rejected 6").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Reject 6" })).toHaveCount(0);
});

test("Owner evening: POS upload → Sell-out → plan → buy → messages → confirm sheet → Mark as sent → Tracking (spec path 3)", async ({ page }) => {
  await enterAsOwner(page);
  await expect(page.getByText("POS not synced")).toBeVisible();
  // A file that is not a POS export is refused in words; the numbers stay hidden.
  await page.locator('input[type="file"]').setInputFiles({ name: "wrong.csv", mimeType: "text/csv", buffer: Buffer.from("name,amount\nx,1\n") });
  await expect(page.getByRole("alert").filter({ hasText: "missing the columns" })).toBeVisible();
  // It offers to say which column is which; this file has no sales in it, so leave it.
  await page.getByRole("form", { name: "Which column is which" }).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Use the sample bakery's export" }).click();
  await expect(page.getByText("POS synced")).toBeVisible();
  await expect(page.getByText("RM 663")).toBeVisible();
  // The import result stays, and the export can be uploaded again (handoff 10).
  await expect(page.getByRole("status", { name: "Last POS upload" })).toContainText("192 receipts imported");
  await expect(page.getByText("Upload again")).toBeVisible();
  await page.screenshot({ path: "test-results/owner-1-today.png", fullPage: true });

  await page.getByRole("link", { name: /Kaya roll/ }).click();
  await expect(page.getByText("Estimated real demand")).toBeVisible();
  await expect(page.getByText("= 38 ÷")).toBeVisible();
  await page.screenshot({ path: "test-results/owner-2-sell-out.png", fullPage: true });

  await page.goto("/owner/bake-plan");
  await page.getByRole("button", { name: "One less Egg tart" }).click();
  await expect(page.getByText(/You changed 45 → 44 · Tomorrow: 44 Egg tarts · ingredients −RM 1\.10/)).toBeVisible();
  await page.screenshot({ path: "test-results/owner-3-plan.png", fullPage: true });
  await page.getByRole("link", { name: /Next · what to buy/ }).click();

  await expect(page.getByRole("heading", { name: "What to buy" })).toBeVisible();
  const total = page.locator(".total-bar .chip");
  const before = await total.textContent();
  await page.getByRole("button", { name: "One more Butter packs" }).click();
  await expect(total).not.toHaveText(before!);
  await expect(page.getByText(/you changed 5 kg → 6 kg/)).toBeVisible();
  await page.screenshot({ path: "test-results/owner-4-buy.png", fullPage: true });
  await page.getByRole("link", { name: /Next · draft the messages/ }).click();

  await expect(page.getByRole("heading", { name: "Messages to send" })).toBeVisible();
  await expect(page.getByText(/Order · Kilang Tepung Maju/)).toBeVisible();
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
  await page.screenshot({ path: "test-results/owner-6-confirm.png" });
  await page.getByRole("button", { name: `Show message 1 of ${count}` }).click();
  for (let i = 1; i <= count; i++) {
    await expect(page.getByText(`Message ${i} of ${count}`)).toBeVisible();
    await page.getByRole("button", { name: i === 2 ? "Skip this one" : "Mark as sent" }).click();
  }
  await page.waitForURL("**/owner/orders");
  await expect(page.getByText(`${count - 1} sent tonight · 1 skipped`)).toBeVisible();
  await page.getByRole("button", { name: "Agreed" }).first().click();
  await expect(page.getByText("Supplier said: Agreed.")).toBeVisible();
  await page.screenshot({ path: "test-results/owner-7-tracking.png", fullPage: true });

  // The skipped one waits in Messages as "Not sent".
  await page.goto("/owner/messages");
  await expect(page.getByText("Not sent", { exact: true })).toBeVisible();

  // Every message handled: Today's evening card wraps up (r5).
  await page.goto("/owner");
  await expect(page.getByText("Messages done · tomorrow is set")).toBeVisible();
  await expect(page.getByText(`${count - 1} message${count - 1 === 1 ? "" : "s"} sent · 1 skipped`, { exact: false })).toBeVisible();
});

test("Each browser has its own sample bakery: one judge's receiving and Reset leave another's alone (r2 I-D)", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await enterAsStaff(a);
  await enterAsStaff(b);

  await eggsToCheck(a); // Ladang Telur is now a Draft for A only
  await a.goto("/staff/receive");
  await expect(a.getByText("Draft · continue")).toBeVisible();
  await b.goto("/staff/receive");
  await expect(b.getByText("Draft · continue")).toHaveCount(0);

  await eggsToCheck(b);
  await a.getByRole("button", { name: "Reset now" }).click();
  await a.waitForURL("/legacy");
  await b.goto("/staff/receive");
  await expect(b.getByText("Draft · continue")).toBeVisible();
  await a.context().close(); // open pages send heartbeats and keep their places (r6 I-1)
  await b.context().close();
});

test("Receiving: Other… 5 l when neither invoice (6 l) nor order (7 l) is right, and a line read wrongly is removed (handoff 11)", async ({ page }) => {
  await enterAsStaff(page);
  await page.goto("/staff/receive/dairy-segar");
  await page.locator(".sample", { hasText: "Invoice" }).first().click();
  await expect(page.getByText("Invoice read")).toBeVisible();

  // A line that was not on the truck comes off again.
  await page.getByRole("button", { name: "Add item not on the invoice" }).click();
  await page.getByLabel("Item").selectOption("Eggs");
  await page.getByLabel("How many arrived?").fill("30");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Remove Eggs: not on this delivery" }).click();
  await expect(page.getByRole("button", { name: "Remove Eggs: not on this delivery" })).toHaveCount(0);

  await page.getByRole("button", { name: "Other… neither is right" }).click();
  await page.getByLabel("How much Cream really arrived (l)").fill("5");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.getByRole("button", { name: "5 l arrived · change" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next · photograph goods" }).click();
  await page.locator(".sample", { hasText: "cartons" }).first().click();
  await expect(page.getByText("Ready").first()).toBeVisible();
  await page.getByRole("button", { name: "Next · check each item" }).click();
  await page.getByRole("button", { name: "Open photo" }).click(); // the Spot Check
  await page.getByRole("button", { name: "Close photo" }).click();
  await page.getByRole("button", { name: "Accept all 5 l" }).click();
  await expect(page.getByRole("button", { name: "Next · expiry labels" })).toBeEnabled({ timeout: 10_000 });
  await page.getByRole("button", { name: "Next · expiry labels" }).click();
  await page.locator(".sample", { hasText: "label" }).first().click();
  await expect(page.getByText("Text seen: EXP 06/12/26")).toBeVisible(); // the label's own words (r6 nit 7)
  await page.getByRole("button", { name: "Next · confirm" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Delivery checked")).toBeVisible();
  await expect(page.getByText(/Cream: 5 l · expires/)).toBeVisible();
  // Ladang Telur is still to check, so there is a next delivery (r6 nit 9).
  await expect(page.getByRole("link", { name: "Next delivery" })).toBeVisible();
});

test("Throw away: reloading inside the Undo window still shows the row as thrown away (r6 nit 2)", async ({ page }) => {
  await enterAsStaff(page);
  await page.getByRole("button", { name: /^Throw away \D+, / }).first().click();
  await page.getByRole("button", { name: "Dropped" }).click();
  await page.getByRole("button", { name: /^Throw away \d/ }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "Thrown away · Dropped" })).toBeVisible({ timeout: 20_000 });
});

test("Owner imports a POS export with the shop's own column names, DD/MM/YYYY dates and semicolons (handoff 11–12)", async ({ page }) => {
  await enterAsOwner(page);
  const csv = ["No Resit;Tarikh;Masa;Barang;Kuantiti;Jumlah (RM)", "T-001;30/11/2026;09:15;Kaya roll;2;RM5.60", "T-002;30/11/2026;3:05 PM;Egg tart;1;RM3.50", ""].join("\n");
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
  const changed = csv.replace("Kaya roll;2;RM5.60", "Kaya roll;3;RM8.40");
  await page.locator('input[type="file"]').setInputFiles({ name: "pos-kedai.csv", mimeType: "text/csv", buffer: Buffer.from(changed) });
  await expect(page.getByText("1 receipt changed in the POS since it was imported")).toBeVisible();
});

test("A judge who opens the Owner first can play the staff's morning and see the loop (r4 I-D)", async ({ page }) => {
  await enterAsOwner(page);
  await expect(page.getByText("The morning hasn't happened yet")).toBeVisible();
  await page.getByRole("button", { name: "Play the staff's morning for me" }).click();
  await expect(page.getByRole("region", { name: "Return to send: Eggs" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Eggs × 6/).first()).toBeVisible();
  await expect(page.getByText("The morning hasn't happened yet")).toHaveCount(0);
  await page.screenshot({ path: "test-results/owner-after-morning.png", fullPage: true });
});
