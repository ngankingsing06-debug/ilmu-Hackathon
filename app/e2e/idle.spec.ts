import { expect, test } from "@playwright/test";
import { enterAs } from "./enter";

test("Shared phone: after 10 minutes untouched, the next tap asks who is working, then returns to the same screen (r1 N13)", async ({ page }) => {
  await page.clock.install();
  await enterAs(page, "staff");
  await page.getByRole("link", { name: "Open shelf check" }).click();
  await page.waitForURL("**/staff/shelf-check");

  await page.clock.fastForward("11:00");
  await page.getByRole("button", { name: "One less Baker's Choice Cake Flour 1 kg" }).click(); // swallowed: asks who first
  await page.waitForURL(/\/staff\/switch\?back=/);
  await expect(page.getByText("The phone was left for 10 minutes")).toBeVisible();
  await page.getByRole("button", { name: "Hafiz" }).click();
  await page.waitForURL("**/staff/shelf-check");
  await expect(page.getByText(/Hafiz/).first()).toBeVisible();
  await expect(page.getByText("1 change")).toHaveCount(0); // the swallowed tap changed nothing
});
