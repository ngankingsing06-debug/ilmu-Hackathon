"""Screenshot the real Reports trend card (before), then change only the page in the browser (a Prediction
bracket over the forecast days, the notes as short bullets) and screenshot it again (after). No app code changes."""
import os
import pathlib, sys
from playwright.sync_api import sync_playwright
SP = pathlib.Path(__file__).parent
OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
BASE = "http://localhost:3131"
AFTER_JS = r"""() => {
  const s = document.querySelector('section.trend');
  const svg = s.querySelector('.trend-plot svg');
  const NS = 'http://www.w3.org/2000/svg';
  const dots = [...svg.querySelectorAll('.tg-fc-dot')].map(c => +c.getAttribute('cx'));
  const today = +svg.querySelector('.tg-today').getAttribute('x1');
  const x0 = today + 8, x1 = Math.max(...dots) + 8, y = 21;
  const gold = getComputedStyle(svg.querySelector('.tg-fc-text')).fill;
  // The "Next 7 days" pill and its leader give way to the bracket.
  svg.querySelectorAll('.tg-fc-pill, .tg-fc-text, .tg-fc-lead').forEach(e => e.remove());
  const g = document.createElementNS(NS, 'g');
  const mk = (tag, attrs, parent = g) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.appendChild(e); return e; };
  const plotTop = 41, plotBottom = +svg.querySelector('.tg-today').getAttribute('y2');
  // A light gold band behind the predicted days, under everything else.
  const band = document.createElementNS(NS, 'rect');
  for (const [k, v] of Object.entries({ x: x0 - 4, y: plotTop, width: x1 - x0 + 8, height: plotBottom - plotTop, fill: 'rgba(255, 217, 90, 0.10)' })) band.setAttribute(k, v);
  svg.insertBefore(band, svg.firstChild.nextSibling);
  const label = 'Prediction', w = 92, cx = (x0 + x1) / 2;
  mk('line', { x1: x0, y1: y, x2: cx - w / 2 - 4, y2: y, stroke: gold, 'stroke-width': 1.6 });
  mk('line', { x1: cx + w / 2 + 4, y1: y, x2: x1, y2: y, stroke: gold, 'stroke-width': 1.6 });
  mk('path', { d: `M${x0},${y} l7,-4.5 v9 z`, fill: gold });
  mk('path', { d: `M${x1},${y} l-7,-4.5 v9 z`, fill: gold });
  mk('rect', { x: cx - w / 2, y: y - 11, width: w, height: 22, rx: 11, fill: 'rgb(255, 248, 220)', stroke: gold, 'stroke-width': 1 });
  const t = mk('text', { x: cx, y: y + 4.5, 'text-anchor': 'middle', fill: gold, 'font-size': 12, 'font-weight': 700 }); t.textContent = label;
  mk('line', { x1: x0, y1: y + 5, x2: x0, y2: plotBottom, stroke: gold, 'stroke-width': 1, 'stroke-dasharray': '2 4', opacity: .55 });
  mk('line', { x1: x1, y1: y + 5, x2: x1, y2: plotBottom, stroke: gold, 'stroke-width': 1, 'stroke-dasharray': '2 4', opacity: .55 });
  s.querySelectorAll('.trend-legend li').forEach(li => { if (li.textContent.trim() === 'Forecast') li.lastChild.textContent = 'Prediction'; });
  svg.appendChild(g);

  // The notes under the chart, as short bullets.
  const low = [...svg.querySelectorAll('text')].map(e => e.textContent).find(x => /^Lowest/.test(x)) || '';
  const high = [...svg.querySelectorAll('text')].map(e => e.textContent).find(x => /^Highest/.test(x)) || '';
  const amt = (x) => (x.match(/RM [\d.,]+k?/) || [''])[0];
  s.querySelectorAll('.trend-why, .trend-note').forEach(e => e.remove());
  const box = document.createElement('div');
  box.className = 'mock-notes';
  box.innerHTML = `
    <div><h3>Highs and lows</h3><ul>
      <li><i class="hi"></i><b>Highest · Thu 19 Nov · RM 33.1k</b><span>6 trade orders over RM 1,000</span></li>
      <li><i class="lo"></i><b>Lowest · Wed 18 Nov · RM 1.7k</b><span>No big order. A usual Wednesday makes RM 18.7k</span></li>
    </ul></div>
    <div><h3 class="fc">Prediction · 8 – 14 Dec</h3><ul>
      <li><b>About RM 93.2k this week</b><span>Likely between RM 64.3k and RM 122.1k</span></li>
      <li><b>How it is worked out</b><span>Each day = the same weekday's average over the last 8 weeks</span></li>
      <li><b>Selling faster lately</b><span>Last week RM 17.3k a day, usual RM 13.4k</span></li>
      <li><b>Christmas not added</b><span>Last year these weeks sold 40.8% more. Adding it made past festival weeks less accurate, so it is left out</span></li>
    </ul></div>`;
  const style = document.createElement('style');
  style.textContent = `
    .mock-notes { display: grid; grid-template-columns: 1fr 1.4fr; gap: 28px; margin-top: 14px; padding-top: 14px; border-top: 1px solid #e5e7eb; }
    .mock-notes h3 { font-size: 13px; font-weight: 700; color: #172A43; margin: 0 0 8px; text-transform: none; }
    .mock-notes h3.fc { color: ${gold}; }
    .mock-notes ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .mock-notes li { display: grid; grid-template-columns: 14px 1fr; column-gap: 8px; font-size: 13px; line-height: 1.45; color: #4b5563; }
    .mock-notes li::before { content: '•'; color: #9ca3af; grid-row: span 2; }
    .mock-notes li:has(i)::before { content: none; }
    .mock-notes li i { width: 10px; height: 10px; border-radius: 50%; margin-top: 4px; grid-row: span 2; border: 2px solid #172A43; box-sizing: border-box; }
    .mock-notes li i.hi { background: #FFD95A; }
    .mock-notes li b { color: #172A43; font-weight: 600; }
    .mock-notes li span { grid-column: 2; }`;
  document.head.appendChild(style);
  const plot = s.querySelector('.trend-plot');
  const after = s.querySelector('.trend-readout') || plot;
  after.insertAdjacentElement('afterend', box);
}"""
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
    page.goto(f"{BASE}/sign-in/owner")
    page.fill("input[name=phone]", os.environ["OWNER_PHONE"])
    page.fill("input[name=password]", os.environ["OWNER_PASSWORD"])
    page.click("button[type=submit]"); page.wait_for_url(lambda u: "/sign-in" not in u, timeout=30000)
    page.goto(f"{BASE}/owner/workspace?view=reports", wait_until="networkidle")
    card = page.locator("section.trend"); card.wait_for()
    card.screenshot(path=str(OUT / "before.png"))
    page.evaluate(AFTER_JS)
    card.screenshot(path=str(OUT / "after.png"))
    b.close()
print("ok")
