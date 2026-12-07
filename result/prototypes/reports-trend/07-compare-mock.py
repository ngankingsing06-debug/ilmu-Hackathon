"""Design 07 part 2: Compare previous period, drawn each day and in red. The previous period's daily values are read off
the app's own chart for that period (custom range), converted with the y-axis ticks and redrawn on the current chart."""
import os
import pathlib, json, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(pathlib.Path(__file__).parent))
SP = pathlib.Path(__file__).parent
OUT = pathlib.Path(r"C:/maven/ilmuHack/result/prototypes/reports-trend")
BASE = "http://localhost:3131"

src = (SP / "daily-mock.py").read_text(encoding="utf-8")
JS = src.split('JS = r"""', 1)[1].split('"""', 1)[0]
FIX_READOUT = src.split('FIX_READOUT = r"""', 1)[1].split('"""', 1)[0]
TICKS = r"""() => {
  const svg = document.querySelector('.trend-plot svg');
  const t = [...svg.querySelectorAll('text')].filter(e => /^\d+(\.\d+)?k?$/.test(e.textContent.trim()) && +e.getAttribute('x') < 80)
    .map(e => { const s = e.textContent.trim(); return [+(s.endsWith('k') ? parseFloat(s) * 1000 : s), +e.getAttribute('y')]; });
  return t;
}"""
READ = r"""(ticks) => {
  const svg = document.querySelector('.trend-plot svg');
  const [a, b] = [ticks[0], ticks.at(-1)];
  const val = y => a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
  return [...svg.querySelectorAll('circle.tg-daily-dot')].map(c => [+c.getAttribute('cx'), val(+c.getAttribute('cy'))]);
}"""
DRAW = r"""([pts, ticks]) => {
  const svg = document.querySelector('.trend-plot svg');
  const [a, b] = [ticks[0], ticks.at(-1)];
  const Y = v => a[1] + (v - a[0]) * (b[1] - a[1]) / (b[0] - a[0]);
  const old = [...svg.querySelectorAll('path.tg-prev')];
  const host = old[0];
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'M' + pts.map(([x, v]) => x.toFixed(1) + ',' + Y(v).toFixed(1)).join(' L'));
  p.setAttribute('fill', 'none'); p.setAttribute('stroke', '#D64545'); p.setAttribute('stroke-width', pts.length > 31 ? '1.25' : '2'); p.setAttribute('stroke-linejoin', 'round');
  if (pts.length <= 31) for (const [x, v] of pts) { const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); c.setAttribute('cx', x); c.setAttribute('cy', Y(v)); c.setAttribute('r', 2.5); c.setAttribute('fill', '#D64545'); host.after(c); }
  host.after(p); old.forEach(e => e.remove());
  const li = [...document.querySelectorAll('section.trend li')].find(l => l.textContent.trim() === 'Previous period');
  if (li) { const i = li.querySelector('i'); i.style.cssText = 'width:18px;border-top:3px solid #D64545;border-radius:2px;background:none'; }
}"""
def sign_in(page):
    page.goto(f"{BASE}/sign-in/owner")
    page.fill("input[name=phone]", os.environ["OWNER_PHONE"])
    page.fill("input[name=password]", os.environ["OWNER_PASSWORD"])
    page.click("button[type=submit]"); page.wait_for_url(lambda u: "/sign-in" not in u, timeout=30000)
def open_(page, q):
    page.goto(f"{BASE}/owner/workspace?view=reports{q}", wait_until="networkidle"); page.locator(".trend-plot svg").first.wait_for()
def shot(page, path):
    t = page.locator("section.trend"); b = t.bounding_box(); s = page.locator(".trend-plot").bounding_box()
    page.screenshot(path=str(path), clip={"x": b["x"], "y": s["y"] - 70, "width": b["width"], "height": s["height"] + 170})
with sync_playwright() as p:
    br = p.chromium.launch(); page = br.new_page(viewport={"width": 1180, "height": 2600})
    sign_in(page)
    for name, cur, prev in [("1m", "", "&range=custom&from=2026-10-13&to=2026-11-09"),
                            ("1y", "&range=custom&from=2025-12-08&to=2026-12-07", "&range=custom&from=2024-12-08&to=2025-12-07")]:
        open_(page, prev); pts = page.evaluate(READ, page.evaluate(TICKS)); print(name, "prev dots", len(pts))
        open_(page, cur)
        page.check("section.trend input[type=checkbox]"); page.wait_for_timeout(500)
        cur_dots = page.evaluate("() => [...document.querySelectorAll('.trend-plot circle.tg-daily-dot')].map(c => +c.getAttribute('cx'))")
        if name == "1m":  # current chart has the prediction: re-space the previous 28 days on this chart's day positions
            step = (cur_dots[-1] - cur_dots[0]) / (len(cur_dots) - 1); print("cur dots", len(cur_dots))
            pts = [[cur_dots[0] + i * step, v] for i, (_, v) in enumerate(pts)]
        page.evaluate(JS); page.evaluate(DRAW, [pts, page.evaluate(TICKS)]); page.evaluate(FIX_READOUT)
        shot(page, OUT / f"07-compare-{name}.png")
    # a day picked on the chart (pointer), each day line
    open_(page, ""); bb = page.locator(".trend-plot").bounding_box()
    page.mouse.move(bb["x"] + bb["width"] * 0.3, bb["y"] + bb["height"] * 0.5, steps=5); page.wait_for_timeout(500)
    page.evaluate(JS); page.evaluate(FIX_READOUT)
    shot(page, OUT / "07-after-hover.png")
    br.close()
