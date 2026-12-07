"""Design 09: next month on the week and month charts (user 2026-12-07: "这些没有 predict 接下来的一个月的材料需求",
chose: the line goes on into next month AND the materials to buy show under it). Actual weeks and months come from the
live site's Export CSV (09-get-csv.py); the forecast numbers are ILLUSTRATIVE (the live site has no monthly forecast
saved yet), so the board says so. Writes 09-next-month.html; renders it to PNG."""
import csv, datetime as dt, math, pathlib, sys
from playwright.sync_api import sync_playwright

SP = pathlib.Path(__file__).parent
PIC = pathlib.Path(r"C:/maven/ilmuHack/pic/reports-trend")
D = dt.date.fromisoformat
days = {}
for r in csv.DictReader(open(SP / "csv-09-year.csv", encoding="utf-8")):
    days[D(r["date"])] = float(r["revenue"]) if r["revenue"] else None  # revenue already holds trade
first, last_data, today = D("2025-12-08"), D("2026-12-04"), D("2026-12-07")
NAVY, GOLD, GOLD_DK, GRID, MUTED, PALE = "#172A43", "#FFD95A", "#C99A06", "#E5E8EE", "#6B7280", "#FFF7DA"

# Actual weeks, Mon-Sun.
monday = first - dt.timedelta(days=first.weekday())
weeks = []
d = monday
while d <= last_data:
    span = [d + dt.timedelta(days=k) for k in range(7)]
    vals = [days.get(x) for x in span if first <= x <= last_data]
    weeks.append({"from": d, "to": span[-1], "v": sum(v for v in vals if v is not None), "part": len([v for v in vals if v is not None]) < 7})
    d += dt.timedelta(days=7)
# The part week holding today: actual so far; the forecast takes over from it.
# ILLUSTRATIVE forecast: weeks to the end of next month (Christmas, then the run-up to Chinese New Year on 6 Feb 2027).
# From the part week (30 Nov - 6 Dec) to the week of 25-31 Jan 2027.
fc_vals = [31900, 24800, 27600, 25100, 20400, 26900, 30200, 33800, 35100]
fc_weeks = []
d = weeks[-1]["from"]
for v in fc_vals:
    fc_weeks.append({"from": d, "to": d + dt.timedelta(days=6), "v": v})
    d += dt.timedelta(days=7)
fc_weeks = [w for w in fc_weeks if w["from"] <= D("2027-01-31")]
def share(lo, hi):
    """Forecast RM inside [lo, hi], each forecast week spread evenly over its days; the part week counts only its days after the data."""
    total = 0.0
    for w in fc_weeks:
        for k in range(7):
            day = w["from"] + dt.timedelta(days=k)
            if lo <= day <= hi and day > last_data: total += w["v"] / 7
    return total

def nice(m):
    e = 10 ** math.floor(math.log10(m))
    for f in (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10):
        if f * e >= m: return f * e

def label_span(a, b):
    if a.month == b.month: return f"{a.day}–{b.day} {b.strftime('%b %Y')}"
    return f"{a.day} {a.strftime('%b')} – {b.day} {b.strftime('%b %Y')}"

def week_chart(W=1080, H=330, hover=True):
    L, R, T, B = 56, 18, 40, 46
    pw, ph = W - L - R, H - T - B
    actual = [w for w in weeks if not (w["part"] and w["from"] >= weeks[-1]["from"])]
    part = weeks[-1]
    n = len(actual) + 1 + len(fc_weeks) - 1  # the part week's slot is the first forecast slot too
    top = nice(max(max(w["v"] for w in actual), max(w["v"] for w in fc_weeks)) * 1.08)
    X = lambda i: L + pw * (i + 0.5) / n
    Y = lambda v: T + ph - ph * v / top
    s = [f'<svg viewBox="0 0 {W} {H}" width="{W}" height="{H}" xmlns="http://www.w3.org/2000/svg" font-size="12">',
         f'<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{GOLD}" stop-opacity=".45"/><stop offset="1" stop-color="{GOLD}" stop-opacity=".05"/></linearGradient>'
         f'<pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="{GOLD}" stroke-opacity=".35" stroke-width="2"/></pattern></defs>']
    i_part = len(actual)
    # Forecast region from the part week on.
    x0 = X(i_part) - pw / n / 2
    s.append(f'<rect x="{x0:.1f}" y="{T}" width="{W - R - x0:.1f}" height="{ph}" fill="{PALE}"/>')
    s.append(f'<text x="{x0 + 8:.1f}" y="{T + 14}" fill="{GOLD_DK}" font-weight="700">Forecast</text>')
    for k in range(5):
        v = top * k / 4; y = Y(v)
        s.append(f'<line x1="{L}" x2="{W-R}" y1="{y:.1f}" y2="{y:.1f}" stroke="{GRID}"/>')
        s.append(f'<text x="{L-8}" y="{y+4:.1f}" text-anchor="end" fill="{MUTED}">{"0" if v == 0 else f"{v/1000:g}k"}</text>')
    # Month ticks.
    allw = actual + [part] + fc_weeks[1:]
    seen = set()
    for i, w in enumerate(allw):
        m = (w["to"].year, w["to"].month)
        if w["to"].day <= 7 and m not in seen:
            seen.add(m)
            lab = w["to"].strftime("%b %Y") if w["to"].month == 1 else w["to"].strftime("%b")
            s.append(f'<text x="{X(i):.1f}" y="{H - B + 22}" text-anchor="middle" fill="{MUTED}">{lab}</text>')
    # Actual line + area.
    pts = [(X(i), Y(w["v"])) for i, w in enumerate(actual)]
    area = f'M{pts[0][0]:.1f},{Y(0):.1f} ' + " ".join(f"L{x:.1f},{y:.1f}" for x, y in pts) + f' L{pts[-1][0]:.1f},{Y(0):.1f} Z'
    s.append(f'<path d="{area}" fill="url(#ga)"/>')
    s.append('<path d="M' + " L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + f'" fill="none" stroke="{NAVY}" stroke-width="2.2"/>')
    for x, y in pts: s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3" fill="{NAVY}"/>')
    # Part week (actual so far), hollow, dashed lead.
    px, py = X(i_part), Y(part["v"])
    s.append(f'<line x1="{pts[-1][0]:.1f}" y1="{pts[-1][1]:.1f}" x2="{px:.1f}" y2="{py:.1f}" stroke="{NAVY}" stroke-width="1.6" stroke-dasharray="3 3"/>')
    s.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="4.5" fill="#fff" stroke="{NAVY}" stroke-width="2"/>')
    # Forecast: from the last whole week, the part week's whole-week forecast, then the weeks to the end of next month.
    fpts = [pts[-1]] + [(X(i_part + k), Y(w["v"])) for k, w in enumerate(fc_weeks)]
    s.append('<path d="M' + " L".join(f"{x:.1f},{y:.1f}" for x, y in fpts) + f'" fill="none" stroke="{GOLD_DK}" stroke-width="2.4" stroke-dasharray="6 5"/>')
    for x, y in fpts[1:]: s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4" fill="#fff" stroke="{GOLD_DK}" stroke-width="2"/>')
    # Next month bracket on the axis.
    jan = [i_part + k for k, w in enumerate(fc_weeks) if w["to"] >= D("2027-01-04")]
    if jan:
        a, b = X(jan[0]) - pw / n / 2, X(jan[-1]) + pw / n / 2
        y = H - B + 34
        s.append(f'<path d="M{a:.1f},{y-6} V{y} H{b:.1f} V{y-6}" fill="none" stroke="{GOLD_DK}" stroke-width="1.5"/>')
    if hover:
        k = 7
        x, y = X(i_part + k), Y(fc_weeks[k]["v"])
        s.append(f'<line x1="{x:.1f}" x2="{x:.1f}" y1="{T}" y2="{T+ph}" stroke="{NAVY}" stroke-opacity=".35"/>')
        s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="7" fill="none" stroke="{GOLD_DK}" stroke-width="2"/>')
    s.append("</svg>")
    return "\n".join(s), fc_weeks

def month_chart(W=1080, H=300):
    L, R, T, B = 56, 18, 40, 40
    pw, ph = W - L - R, H - T - B
    months = {}
    for d0, v in days.items():
        if v is None: continue
        months.setdefault((d0.year, d0.month), 0)
        months[(d0.year, d0.month)] += v
    keys = [k for k in sorted(months) if k >= (2025, 12) and k <= (2026, 11)]
    whole = [(k, months[k]) for k in keys if k != (2025, 12)]
    dec_so_far = months.get((2026, 12), 0)
    dec_fc, jan_fc = dec_so_far + share(D("2026-12-01"), D("2026-12-31")), share(D("2027-01-01"), D("2027-01-31"))
    n = len(whole) + 2
    top = nice(max(max(v for _, v in whole), dec_fc, jan_fc) * 1.08)
    X = lambda i: L + pw * (i + 0.5) / n
    Y = lambda v: T + ph - ph * v / top
    s = [f'<svg viewBox="0 0 {W} {H}" width="{W}" height="{H}" xmlns="http://www.w3.org/2000/svg" font-size="12">',
         f'<defs><linearGradient id="gm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{GOLD}" stop-opacity=".45"/><stop offset="1" stop-color="{GOLD}" stop-opacity=".05"/></linearGradient></defs>']
    x0 = X(len(whole)) - pw / n / 2
    s.append(f'<rect x="{x0:.1f}" y="{T}" width="{W - R - x0:.1f}" height="{ph}" fill="{PALE}"/>')
    s.append(f'<text x="{x0 + 8:.1f}" y="{T + 14}" fill="{GOLD_DK}" font-weight="700">Forecast</text>')
    for k in range(5):
        v = top * k / 4; y = Y(v)
        s.append(f'<line x1="{L}" x2="{W-R}" y1="{y:.1f}" y2="{y:.1f}" stroke="{GRID}"/>')
        s.append(f'<text x="{L-8}" y="{y+4:.1f}" text-anchor="end" fill="{MUTED}">{"0" if v == 0 else f"{v/1000:g}k"}</text>')
    names = [dt.date(y, m, 1).strftime("%b") for (y, m), _ in whole] + ["Dec", "Jan 2027"]
    for i, lab in enumerate(names):
        s.append(f'<text x="{X(i):.1f}" y="{H - B + 22}" text-anchor="middle" fill="{MUTED}">{lab}</text>')
    pts = [(X(i), Y(v)) for i, (_, v) in enumerate(whole)]
    area = f'M{pts[0][0]:.1f},{Y(0):.1f} ' + " ".join(f"L{x:.1f},{y:.1f}" for x, y in pts) + f' L{pts[-1][0]:.1f},{Y(0):.1f} Z'
    s.append(f'<path d="{area}" fill="url(#gm)"/>')
    s.append('<path d="M' + " L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + f'" fill="none" stroke="{NAVY}" stroke-width="2.2"/>')
    for x, y in pts: s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3.5" fill="{NAVY}"/>')
    fpts = [pts[-1], (X(len(whole)), Y(dec_fc)), (X(len(whole) + 1), Y(jan_fc))]
    s.append('<path d="M' + " L".join(f"{x:.1f},{y:.1f}" for x, y in fpts) + f'" fill="none" stroke="{GOLD_DK}" stroke-width="2.4" stroke-dasharray="6 5"/>')
    for x, y in fpts[1:]: s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4.5" fill="#fff" stroke="{GOLD_DK}" stroke-width="2"/>')
    # December: the part already sold, as a solid stub under the forecast point.
    dx = X(len(whole))
    s.append(f'<line x1="{dx:.1f}" x2="{dx:.1f}" y1="{Y(0):.1f}" y2="{Y(dec_so_far):.1f}" stroke="{NAVY}" stroke-width="10" stroke-opacity=".85"/>')
    s.append(f'<text x="{dx + 9:.1f}" y="{Y(dec_so_far) - 4:.1f}" fill="{NAVY}" font-size="11">sold so far</text>')
    s.append("</svg>")
    return "\n".join(s), dec_so_far, dec_fc, jan_fc

wsvg, fcw = week_chart()
msvg, dec_so_far, dec_fc, jan_fc = month_chart()
jan_weeks_total = jan_fc
last_jan = sum(v for d0, v in days.items() if v is not None and d0.year == 2026 and d0.month == 1)
hover_w = fcw[7]
CSS = (SP / "board.css").read_text(encoding="utf-8") if (SP / "board.css").exists() else ""
page = f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: Inter; src: url(inter-latin.woff2) format('woff2'); font-weight: 100 900; }}
body {{ font-family: Inter, system-ui, sans-serif; background: #F3F4F6; color: {NAVY}; margin: 0; padding: 32px; width: 1180px; }}
h1 {{ font-size: 26px; margin: 0 0 4px; }} .sub {{ color: {MUTED}; margin: 0 0 22px; font-size: 14px; }}
.frame {{ background: #fff; border: 1px solid #E5E8EE; border-radius: 16px; padding: 20px 22px; margin-bottom: 26px; }}
.tag {{ display: inline-block; background: {NAVY}; color: #fff; border-radius: 999px; padding: 3px 12px; font-size: 12px; font-weight: 700; margin-bottom: 10px; }}
.seg {{ display: inline-flex; background: #EEF0F4; border: 1px solid #E1E4EA; border-radius: 12px; padding: 4px; gap: 2px; font-size: 14px; }}
.seg span {{ padding: 8px 14px; border-radius: 9px; color: #4B5563; }} .seg .on {{ background: #fff; border: 1.5px solid {NAVY}; color: {NAVY}; font-weight: 700; }}
.legend {{ display: flex; gap: 18px; font-size: 14px; color: #374151; margin: 12px 0 4px; align-items: center; }}
.l-line {{ display: inline-block; width: 22px; height: 3px; background: {NAVY}; vertical-align: middle; margin-right: 6px; }}
.l-part {{ display: inline-block; width: 9px; height: 9px; border: 2px solid {NAVY}; border-radius: 50%; vertical-align: middle; margin-right: 6px; }}
.l-fc {{ display: inline-block; width: 22px; border-top: 3px dashed {GOLD_DK}; vertical-align: middle; margin-right: 6px; }}
.readout {{ background: #F7F8FA; border: 1px solid #E5E8EE; border-radius: 12px; padding: 12px 16px; font-size: 15px; margin-top: 6px; }}
.readout b {{ font-weight: 700; }}
.next {{ display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 14px; }}
.tile {{ border: 1px solid #E5E8EE; border-radius: 14px; padding: 16px 18px; }}
.tile.dark {{ background: {NAVY}; color: #fff; border: 0; }}
.tile .k {{ font-size: 13px; color: {MUTED}; }} .tile.dark .k {{ color: #C7CEDA; }}
.tile .v {{ font-size: 28px; font-weight: 800; margin: 4px 0 2px; }} .tile.dark .v {{ color: {GOLD}; }}
.tile .c {{ font-size: 13px; color: {MUTED}; line-height: 1.45; }} .tile.dark .c {{ color: #DCE1EA; }}
.btn {{ display: inline-block; margin-top: 12px; background: {GOLD}; color: {NAVY}; font-weight: 700; border-radius: 10px; padding: 10px 16px; font-size: 14px; }}
.note {{ font-size: 13px; color: {MUTED}; margin: 10px 0 0; }}
.callouts {{ font-size: 14px; line-height: 1.6; margin: 0; padding-left: 20px; }}
.warn {{ background: #FFF7DA; border: 1px dashed {GOLD_DK}; border-radius: 10px; padding: 10px 14px; font-size: 13px; margin-bottom: 18px; }}
</style></head><body>
<h1>Design 09 · Next month on the week and month charts</h1>
<p class="sub">Reports · 1 year. Actual weeks and months: the live sample shop (Export CSV, sales to Fri 4 Dec 2026). </p>
<div class="warn"><b>Forecast numbers on this board are illustrative.</b> The live site has no monthly forecast saved yet; the real ones come from the same forecast as the Monthly buy plan, so the chart and the plan always agree.</div>

<div class="frame"><span class="tag">A · Each week</span>
<div class="seg"><span>Each day</span><span class="on">Each week</span><span>Each month</span></div>
<div class="legend"><span><i class="l-line"></i>Each week</span><span><i class="l-part"></i>Part week</span><span><i class="l-fc"></i>Forecast to the end of January</span></div>
{wsvg}
<div class="readout"><b>Forecast · {label_span(hover_w['from'], hover_w['to'])} · RM {hover_w['v']:,}</b> · from the monthly forecast of Fri 4 Dec · past months were off by about 24% of sales</div>
<div class="next">
  <div class="tile"><div class="k">Next month · January 2027 · forecast sales</div><div class="v">RM {jan_weeks_total/1000:,.1f}k</div>
  <div class="c">Same month last year: RM {last_jan/1000:,.1f}k. Usually within ±24% (how far past months were off). Christmas week and the run-up to Chinese New Year (Sat 6 Feb) are counted in.</div></div>
  <div class="tile dark"><div class="k">Materials to buy for January 2027</div><div class="v">RM 52.3k</div>
  <div class="c">1,240 packs · 96 items · 6 Suppliers. First orders by Tue 22 Dec (Alat Bakeri Global needs 10 days).</div>
  <span class="btn">Monthly buy plan ›</span></div>
</div>
</div>

<div class="frame"><span class="tag">B · Each month</span>
<div class="seg"><span>Each day</span><span>Each week</span><span class="on">Each month</span></div>
<div class="legend"><span><i class="l-line"></i>Each month</span><span><i class="l-fc"></i>Forecast: rest of December, then January</span></div>
{msvg}
<div class="readout"><b>December 2026 · RM {dec_so_far/1000:,.1f}k sold so far · RM {dec_fc/1000:,.1f}k expected for the month</b> · January 2027 forecast RM {jan_fc/1000:,.1f}k</div>
</div>

<div class="frame"><span class="tag">How it works</span>
<ul class="callouts">
<li><b>Where the forecast comes from:</b> the newest monthly forecast (the one the Monthly buy plan uses), turned into RM with today's selling prices, spread over the days by each weekday's share of sales. December's rest uses the same days the plan counts as "sells before the 1st".</li>
<li><b>How far it goes:</b> to the end of next month. In Each week the forecast takes the part week and the weeks to the end of January (a bracket marks January); in Each month, the rest of this month and next month.</li>
<li><b>Drawn apart from the actual:</b> a pale "Forecast" area, a dashed gold line and hollow gold points; the actual stays navy. Pointing at a forecast point says it is a forecast, from which run, and how far past months were off.</li>
<li><b>Under the chart, two tiles:</b> next month's forecast sales, and the materials to buy for it (the plan's total, packs, items, Suppliers and the first order day) with "Monthly buy plan ›".</li>
<li><b>When there is no forecast for next month:</b> no dashed line; the right tile says "No forecast for January 2027 yet" and still links to the plan.</li>
<li><b>Compare (last year in red)</b> stays as it is; with Compare on, the forecast is hidden, as in the day view.</li>
<li><b>Scope:</b> All products, a category or one product (the forecast is per product, so a category adds up its products).</li>
</ul></div>
</body></html>"""
html_path = SP / "09-next-month.html"
html_path.write_text(page, encoding="utf-8")
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1244, "height": 1000})
    pg.goto(html_path.as_uri(), wait_until="networkidle")
    pg.screenshot(path=str(PIC / "09-next-month.png"), full_page=True)
    b.close()
print("written", PIC / "09-next-month.png")
