"""Design 09 input: the live site's own Export CSV for the last year (Reports, 1 year).
Usage: python -I 09-get-csv.py <cookie file> ; the cookie file holds an Owner session (never committed)."""
import pathlib, sys
from playwright.sync_api import sync_playwright

SP = pathlib.Path(__file__).parent
BASE = "https://stockvia-app.vercel.app"
pairs = dict(p.split("=", 1) for p in open(sys.argv[1]).read().strip().split("; "))
with sync_playwright() as p:
    br = p.chromium.launch()
    ctx = br.new_context(viewport={"width": 1280, "height": 1600}, accept_downloads=True)
    ctx.add_cookies([{"name": k, "value": v, "domain": "stockvia-app.vercel.app", "path": "/", "secure": True, "httpOnly": True} for k, v in pairs.items()])
    page = ctx.new_page()
    page.goto(f"{BASE}/owner/workspace?view=reports&range=1y", wait_until="networkidle")
    page.locator(".trend-plot svg").first.wait_for()
    with page.expect_download() as d:
        page.click("button.trend-export")
    d.value.save_as(str(SP / "csv-09-year.csv"))
    page.screenshot(path=str(SP / "09-before.png"), full_page=True)
    br.close()
print("saved")
