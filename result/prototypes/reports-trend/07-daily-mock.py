"""Design 07: no 7-day average, the line is each day's value. Real pages; 'after' only redraws the chart's SVG in the browser."""
import os
import pathlib
from playwright.sync_api import sync_playwright
SP = pathlib.Path(__file__).parent
OUT = pathlib.Path(r"C:/maven/ilmuHack/result/prototypes/reports-trend")
BASE = "http://localhost:3131"
JS = r"""() => {
  const svg = document.querySelector('section.trend svg');
  const pt = c => [+c.getAttribute('cx'), +c.getAttribute('cy')];
  const dots = [...svg.querySelectorAll('circle.tg-daily-dot')].map(pt);
  if (!dots.length) return 'short';
  const many = dots.length > 31;
  const path = p => 'M' + p.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' L');
  const area0 = svg.querySelector('path.tg-area');
  const y0 = +area0.getAttribute('d').trim().split(/[ ,LZ]+/).filter(Boolean).at(-1);
  for (const line of svg.querySelectorAll('path.tg-line')) {
    const b = line.getBBox();
    const p = dots.filter(([x]) => x >= b.x - 1 && x <= b.x + b.width + 1);
    const d = path(p);
    line.setAttribute('d', d);
    if (many) { line.style.strokeWidth = '1.25px'; }
    const area = line.previousElementSibling;
    if (area && area.classList.contains('tg-area')) area.setAttribute('d', `${d} L${p.at(-1)[0]},${y0} L${p[0][0]},${y0} Z`);
    if (!many) for (const [x, y] of p) { const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); c.setAttribute('class', 'tg-line-dot'); c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 3); line.after(c); }
  }
  svg.querySelectorAll('.tg-daily, .tg-daily-dot').forEach(e => e.remove());
  const fcDots = [...svg.querySelectorAll('circle.tg-fc-dot')];
  const fc = svg.querySelector('path.tg-fc');
  if (fc && fcDots.length) {
    fc.setAttribute('d', path(fcDots.map(pt)));
  }
  // legend: one "Each day" line
  const items = [...document.querySelectorAll('section.trend li')];
  const avg = items.find(li => li.textContent.trim() === '7-day average');
  const each = items.find(li => li.textContent.trim() === 'Each day');
  if (avg) { avg.lastChild.textContent = 'Each day'; }
  if (each) each.remove();
  return 'ok';
}"""
FIX_READOUT = r"""() => { const w = document.createTreeWalker(document.querySelector('section.trend'), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) n.textContent = n.textContent.replace(/\s*·\s*7.day average RM\s*[\d.,k]+/, ''); }"""
def sign_in(page):
    page.goto(f"{BASE}/sign-in/owner")
    page.fill("input[name=phone]", os.environ["OWNER_PHONE"])
    page.fill("input[name=password]", os.environ["OWNER_PASSWORD"])
    page.click("button[type=submit]"); page.wait_for_url(lambda u: "/sign-in" not in u, timeout=30000)
def chart(page, path):
    t = page.locator("section.trend"); b = t.bounding_box()
    svg = page.locator("section.trend svg").first.bounding_box()
    page.screenshot(path=str(path), clip={"x": b["x"], "y": b["y"], "width": b["width"], "height": svg["y"] + svg["height"] - b["y"] + 110}, full_page=True)
with sync_playwright() as p:
    br = p.chromium.launch()
    page = br.new_page(viewport={"width": 1180, "height": 1000})
    sign_in(page)
    for name, q in [("28", ""), ("1y", "&range=custom&from=2025-12-08&to=2026-12-07"), ("6m", "&range=custom&from=2026-06-08&to=2026-12-07")]:
        page.goto(f"{BASE}/owner/workspace?view=reports{q}", wait_until="networkidle"); page.locator("section.trend svg").first.wait_for()
        if name == "28": chart(page, OUT / "07-before-28.png")
        print(name, page.evaluate(JS)); page.evaluate(FIX_READOUT)
        chart(page, OUT / f"07-after-{name}.png")
    # hover a day on the 28-day chart, after the redraw
    page.goto(f"{BASE}/owner/workspace?view=reports", wait_until="networkidle"); page.locator("section.trend svg").first.wait_for()
    page.focus(".trend-plot")
    for _ in range(17): page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(400)
    page.evaluate(JS); page.evaluate(FIX_READOUT)
    page.evaluate("window.scrollTo(0, 0)"); page.wait_for_timeout(200)
    chart(page, OUT / "07-after-hover.png")
    br.close()
