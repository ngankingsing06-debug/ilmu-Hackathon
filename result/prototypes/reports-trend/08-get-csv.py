import os
import pathlib
from playwright.sync_api import sync_playwright
SP = pathlib.Path(__file__).parent; BASE = "http://localhost:3131"
with sync_playwright() as p:
    br = p.chromium.launch(); page = br.new_page(viewport={"width": 1180, "height": 2600}, accept_downloads=True)
    page.goto(f"{BASE}/sign-in/owner"); page.fill("input[name=phone]", os.environ["OWNER_PHONE"])
    page.fill("input[name=password]", os.environ["OWNER_PASSWORD"]); page.click("button[type=submit]"); page.wait_for_url(lambda u: "/sign-in" not in u, timeout=30000)
    for name, q in [("year", "from=2025-12-08&to=2026-12-07"), ("prev", "from=2024-12-08&to=2025-12-07")]:
        page.goto(f"{BASE}/owner/workspace?view=reports&range=custom&{q}", wait_until="networkidle"); page.locator(".trend-plot svg").first.wait_for()
        with page.expect_download() as d: page.click("button.trend-export")
        d.value.save_as(str(SP / f"csv-{name}.csv")); print(name, "saved")
    br.close()
