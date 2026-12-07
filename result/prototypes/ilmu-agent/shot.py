# Screenshots the ILMU agent design boards (board.html #1 … #5) into an output folder.
# Usage: python -I shot.py <board.html> <out dir>
import os, pathlib, sys
from playwright.sync_api import sync_playwright

board, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
url = pathlib.Path(board).resolve().as_uri()
names = {1: "01-connect-running", 2: "02-waits-for-key", 3: "03-ask-before-quotes", 4: "04-yes-is-yours", 5: "05-phone-and-not-yet"}
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1600, "height": 900})
    for n, name in names.items():
        page.goto(f"{url}#{n}")
        page.reload()
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(out, f"{name}.png"))
    browser.close()
