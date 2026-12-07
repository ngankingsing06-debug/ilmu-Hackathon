/**
 * How long the Owner's pages take on a running shop (`next start`, shop mode). Signs in once in a headless
 * browser, then loads each page several times with the session cookie and prints the time to the last byte.
 *
 *   npx tsx scripts/bench-owner.ts --phone "012-888 4321" --password "…" [--base http://localhost:3990] [--runs 5]
 *   … --new-password "…"   the Owner's first sign-in: choose this password when asked
 *   … --browser            also open each page in the browser, to its load event
 *   … --import "<product>" then upload a one-line POS export selling it today (as the Owner does on Today) and
 *                          time the pages again: what a data change costs the next look
 *   … --ask                then time "Confirm suggested limits" and "Ask Suppliers for quotes" on What to buy
 *
 * The first load of each page is reported apart (a cold cache); the median and the slowest are of the rest.
 * --import and --ask write to the shop: run them against a copy, never the shop people use.
 */
import { chromium, type Page } from "@playwright/test";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const BASE = flag("base") ?? "http://localhost:3990";
const RUNS = Number(flag("runs") ?? 5);
const PHONE = flag("phone");
const PASSWORD = flag("password");
const NEW_PASSWORD = flag("new-password");
const IMPORT = flag("import");
const PAGES = (flag("pages") ?? "/owner,/owner/replenishment,/owner/orders,/owner/buy,/owner/ready").split(",");

if (!PHONE || !PASSWORD) {
  console.error('Usage: npx tsx scripts/bench-owner.ts --phone "012-888 4321" --password "…" [--new-password "…"] [--runs 5] [--browser] [--import "<product>"] [--ask]');
  process.exit(1);
}

async function signIn(page: Page): Promise<void> {
  await page.goto(`${BASE}/sign-in/owner`);
  await page.fill('input[name="phone"]', PHONE!);
  await page.fill('input[name="password"]', PASSWORD!);
  await page.click('button[type="submit"]');
  // Signed in: Today; or the first sign-in's "choose your password"; or the form's error.
  const choose = page.locator('input[autocomplete="new-password"]');
  const error = page.locator(".merchant-form-error");
  await Promise.race([
    page.waitForURL((u) => u.pathname === "/owner", { timeout: 120_000 }),
    choose.waitFor({ timeout: 120_000 }),
    error.waitFor({ timeout: 120_000 }),
  ]);
  if (await error.count()) throw new Error(`Sign-in refused: ${await error.innerText()}`);
  if (await choose.count()) {
    if (!NEW_PASSWORD) throw new Error("This Owner must choose a password first: pass --new-password.");
    await choose.fill(NEW_PASSWORD);
    await Promise.all([page.waitForURL((u) => u.pathname === "/owner", { timeout: 120_000 }), page.click('button[type="submit"]')]);
  }
  if (new URL(page.url()).pathname !== "/owner") throw new Error(`Not signed in (at ${page.url()}).`);
}

/** One page load as the server serves it: the whole HTML, with the browser's cookies. */
async function load(path: string, cookie: string): Promise<number> {
  const started = performance.now();
  const response = await fetch(`${BASE}${path}`, { headers: { cookie }, redirect: "manual" });
  await response.text();
  if (response.status !== 200) throw new Error(`${path} answered ${response.status}`);
  return performance.now() - started;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
const s = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
const row = (name: string, times: number[]) =>
  console.log(`${name.padEnd(28)} ${s(times[0]!).padEnd(9)} ${s(median(times.slice(1))).padEnd(9)} ${s(Math.max(...times.slice(1)))}`);

/** Each page: once, then RUNS more times. */
async function timePages(title: string, cookie: string): Promise<void> {
  console.log(`\n${title}\npage                         first     median    slowest   (${RUNS} runs after the first)`);
  for (const path of PAGES) {
    const times: number[] = [];
    for (let i = 0; i <= RUNS; i++) times.push(await load(path, cookie));
    row(path, times);
  }
}

/** Today in Malaysia (UTC+8 all year). */
const shopToday = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page);
  // Every cookie, the Secure ones too (a local run is http://localhost).
  const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");

  await timePages("Server time per page (to the last byte)", cookie);

  // As the Owner sees it: each page opened in the browser, to its load event.
  if (args.includes("--browser")) {
    console.log(`\nIn the browser (to the load event)`);
    for (const path of PAGES) {
      const times: number[] = [];
      for (let i = 0; i <= RUNS; i++) {
        const started = performance.now();
        await page.goto(`${BASE}${path}`, { waitUntil: "load", timeout: 120_000 });
        times.push(performance.now() - started);
      }
      row(path, times);
    }
  }

  if (IMPORT) {
    // The Owner's upload on Today: one receipt selling the product now. Sales, stock and the Buy list's inputs change.
    await page.goto(`${BASE}/owner`);
    const csv = `receipt_id,sold_at,product,quantity,unit_price\nBENCH-${Date.now()},${shopToday()}T10:00:00+08:00,${IMPORT},1,9.90\n`;
    const started = performance.now();
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/owner", { timeout: 120_000 }),
      page.locator('#pos input[type="file"]').setInputFiles({ name: "bench.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }),
    ]);
    await response.finished();
    console.log(`\nPOS import (one line)        ${s(performance.now() - started)} (status ${response.status()})`);
    await timePages("After the import: the first look pays for the change", cookie);
  }

  if (args.includes("--ask")) {
    await page.goto(`${BASE}/owner/buy`);
    /** One button's Server Action on What to buy: the time to its answer, and what it said. */
    const act = async (name: string) => {
      const started = performance.now();
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/owner/buy", { timeout: 120_000 }),
        page.getByRole("button", { name }).click(),
      ]);
      await response.finished();
      const ms = performance.now() - started;
      const said = await page.locator(".act-done, .merchant-form-error").last().innerText({ timeout: 10_000 }).catch(() => "");
      console.log(`${name.padEnd(28)} ${s(ms)} (status ${response.status()}) ${said.replace(/\s+/g, " ").slice(0, 160)}`);
    };
    console.log("");
    // Items without a limit are never asked: confirm the suggested limits first, as the Owner would.
    if (await page.getByRole("button", { name: "Confirm suggested limits" }).count()) await act("Confirm suggested limits");
    await act("Ask Suppliers for quotes");
  }
} finally {
  await browser.close();
}
