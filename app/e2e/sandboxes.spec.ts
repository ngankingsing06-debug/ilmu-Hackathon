import { expect, test, type Browser, type Page } from "@playwright/test";

import { E2E_IDLE_MS as IDLE_MS } from "./enter";

async function judge(browser: Browser, role: "staff" | "owner"): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.getByRole("button", { name: role === "staff" ? "Staff workspace" : "Owner workspace" }).click();
  return page;
}

test("A judge keeps their progress when their sandbox was given to newcomers while they were away (r3 I-1)", async ({ browser }) => {
  await new Promise((resolve) => setTimeout(resolve, IDLE_MS + 1000));
  const a = await judge(browser, "staff");
  await expect(a.getByText("Setting up your sample shop").or(a.getByRole("heading", { name: /Morning/ })).first()).toBeVisible();
  await a.waitForURL("**/staff");
  await a.getByRole("link", { name: "Open shelf check" }).click();
  await a.getByRole("button", { name: "Done · as planned" }).click();
  await a.getByRole("link", { name: "Today" }).first().click(); // leaving commits at once
  await expect(a.getByText("Done for today")).toBeVisible();

  await a.waitForTimeout(IDLE_MS + 1000); // A leaves the phone alone
  for (let i = 0; i < 3; i++) {
    const other = await judge(browser, "owner");
    await other.waitForURL("**/owner");
    await other.context().close();
  }

  await a.waitForTimeout(IDLE_MS + 1000); // the newcomers have left: their places become free
  await a.reload(); // A's sandbox is rebuilt from its change log
  await expect(a.getByText("Done for today")).toBeVisible();
  await a.context().close(); // an open page sends heartbeats and keeps its place (r6 I-1)
});

test("When every sandbox is in use, a newcomer is told so and nobody in use is dropped (r5 I-E)", async ({ browser }) => {
  await new Promise((r) => setTimeout(r, IDLE_MS + 1000)); // the last test's sandboxes are now free
  const busy = await Promise.all([0, 1, 2].map(() => judge(browser, "staff")));
  for (const p of busy) await p.waitForURL("**/staff");

  const late = await judge(browser, "owner");
  await late.waitForURL(/\/\?busy=1/);
  await expect(late.getByText("Every sample shop is in use")).toBeVisible();

  await busy[0]!.reload();
  await expect(busy[0]!.getByText(/Morning|Today's shelf check/).first()).toBeVisible();
  for (const p of [...busy, late]) await p.context().close();
});

test("A hand-made cookie neither opens the Owner pages nor makes a sandbox (r5 I-E)", async ({ browser }) => {
  const context = await browser.newContext();
  await context.addCookies([
    { name: "stockvia-role", value: "owner", url: "http://localhost:3130" },
    { name: "stockvia-demo", value: "11111111-2222-3333-4444-555555555555", url: "http://localhost:3130" },
  ]);
  const page = await context.newPage();
  await page.goto("/owner");
  await expect(page).toHaveURL(/localhost:3130\/(\?.*)?$/);
  await expect(page.getByRole("button", { name: "Owner workspace" })).toBeVisible();
});
