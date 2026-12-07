"""Design 06: range presets 7 days / 1 month / 6 months / 1 year. Real pages; 'after' changes only the filter row in the browser."""
import os
import pathlib
from playwright.sync_api import sync_playwright
SP = pathlib.Path(__file__).parent
OUT = pathlib.Path(r"C:/maven/ilmuHack/result/prototypes/reports-trend")
BASE = "http://localhost:3131"
NEW = [("7", "7 days"), ("1m", "1 month"), ("6m", "6 months"), ("1y", "1 year"), ("month", "This month"), ("last-month", "Last month")]
JS = """([items, pick]) => {
  const nav = document.querySelector('nav.report-periods');
  nav.innerHTML = '';
  for (const [v, label] of items) { const a = document.createElement('a'); a.href = '#'; a.textContent = label; if (v === pick) a.setAttribute('aria-current', 'page'); nav.appendChild(a); }
  const d = document.querySelector('details.analytics-custom'); if (d) d.open = false;
}"""
def sign_in(page):
    page.goto(f"{BASE}/sign-in/owner")
    page.fill("input[name=phone]", os.environ["OWNER_PHONE"])
    page.fill("input[name=password]", os.environ["OWNER_PASSWORD"])
    page.click("button[type=submit]"); page.wait_for_url(lambda u: "/sign-in" not in u, timeout=30000)
def shot(page, path, height=None):
    a = page.locator("section.analytics-filters").bounding_box(); b = page.locator("section.trend").bounding_box()
    bottom = b["y"] + (height if height else b["height"])
    page.screenshot(path=str(path), clip={"x": a["x"] - 16, "y": a["y"] - 16, "width": page.viewport_size["width"] - a["x"] + 16, "height": bottom - a["y"] + 32}, full_page=True)
with sync_playwright() as p:
    br = p.chromium.launch()
    page = br.new_page(viewport={"width": 1180, "height": 900})
    sign_in(page)
    page.goto(f"{BASE}/owner/workspace?view=reports", wait_until="networkidle"); page.locator("section.trend svg").first.wait_for()
    shot(page, OUT / "06-before.png", 900)
    for pick, q in [("1y", "range=custom&from=2025-12-08&to=2026-12-07"), ("6m", "range=custom&from=2026-06-08&to=2026-12-07"), ("1m", "range=custom&from=2026-11-08&to=2026-12-07")]:
        page.goto(f"{BASE}/owner/workspace?view=reports&{q}", wait_until="networkidle"); page.locator("section.trend svg").first.wait_for()
        page.evaluate(JS, [NEW, pick])
        shot(page, OUT / f"06-after-{pick}.png", 900)
    ph = br.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    sign_in(ph)
    ph.goto(f"{BASE}/owner/workspace?view=reports&range=custom&from=2026-06-08&to=2026-12-07", wait_until="networkidle"); ph.locator("section.trend svg").first.wait_for()
    ph.evaluate(JS, [NEW, "6m"])
    a = ph.locator("section.analytics-filters").bounding_box()
    ph.screenshot(path=str(OUT / "06-after-phone.png"), clip={"x": 0, "y": a["y"] - 12, "width": 390, "height": a["height"] + 24}, full_page=True)
    br.close()
print("ok")
