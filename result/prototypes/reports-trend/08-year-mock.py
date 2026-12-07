"""Design 08: 1 year, easier to read. Draws the app's style from the app's own Export CSV (this year and last year):
A) each week (Mon-Sun) and B) each month, with last year in red. Writes the board HTML; board-shot renders it."""
import csv, datetime as dt, math, pathlib, html
SP = pathlib.Path(__file__).parent
OUT = pathlib.Path(r"C:/maven/ilmuHack/result/prototypes/reports-trend")
D = lambda s: dt.date.fromisoformat(s)
def load(name):
    rows = {}
    for r in csv.DictReader(open(SP / f"csv-{name}.csv", encoding="utf-8")):
        rows[D(r["date"])] = (float(r["revenue"]) if r["revenue"] else None, r["status"])
    return rows
cur, prev = load("year"), load("prev")
allday = {**prev, **cur}
start, end = dt.date(2025, 12, 8), dt.date(2026, 12, 7)
def bucket(days):
    vals = [allday.get(d, (None, "not imported")) for d in days]
    total = sum(v for v, _ in vals if v is not None)
    missing = sum(1 for v, s in vals if v is None and s != "shop closed")
    return total, len(days) - missing, len(days)
NAVY, GOLD, RED, GRID, MUTED = "#172A43", "#F2B705", "#D64545", "#E5E8EE", "#6B7280"
def rm(v): return f"RM {v/1000:,.1f}k" if v < 1e6 else f"RM {v/1e6:,.2f}M"
def money(v): return f"RM {v:,.2f}"
def nice(m):
    e = 10 ** math.floor(math.log10(m)); 
    for f in (1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10):
        if f * e >= m: return f * e
def chart(points, labels, title_word, hover):
    """points: list of dict(x0, x1, label, cur, curDays, len, prev, prevDays)"""
    W, H, L, R, T, B = 860, 360, 56, 16, 44, 50
    pw, ph = W - L - R, H - T - B
    top = nice(max(max(p["cur"] for p in points), max(p["prev"] for p in points)) * 1.05)
    n = len(points); X = lambda i: L + (pw * (i + 0.5) / n); Y = lambda v: T + ph - ph * v / top
    s = [f'<svg viewBox="0 0 {W} {H}" width="{W}" height="{H}" xmlns="http://www.w3.org/2000/svg" font-family="Inter" font-size="12">',
         f'<defs><linearGradient id="g{title_word}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{GOLD}" stop-opacity=".28"/><stop offset="1" stop-color="{GOLD}" stop-opacity=".03"/></linearGradient></defs>']
    for k in range(5):
        v = top * k / 4; y = Y(v)
        s.append(f'<line x1="{L}" x2="{W-R}" y1="{y:.1f}" y2="{y:.1f}" stroke="{GRID}"/>')
        s.append(f'<text x="{L-8}" y="{y+4:.1f}" text-anchor="end" fill="{MUTED}">{"0" if v == 0 else f"{v/1000:g}k"}</text>')
    for i, lab in labels: s.append(f'<text x="{X(i):.1f}" y="{H-B+22}" text-anchor="middle" fill="{MUTED}">{lab}</text>')
    full = [i for i, p in enumerate(points) if p["curDays"] == p["len"]]
    pts = [(X(i), Y(points[i]["cur"])) for i in full]
    pp = [(X(i), Y(p["prev"])) for i, p in enumerate(points)]
    path = lambda q: "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in q)
    s.append(f'<path d="{path(pp)}" fill="none" stroke="{RED}" stroke-width="2" stroke-linejoin="round"/>')
    for x, y in pp: s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.5" fill="{RED}"/>')
    s.append(f'<path d="{path(pts)} L{pts[-1][0]:.1f},{Y(0):.1f} L{pts[0][0]:.1f},{Y(0):.1f} Z" fill="url(#g{title_word})"/>')
    s.append(f'<path d="{path(pts)}" fill="none" stroke="{NAVY}" stroke-width="2.5" stroke-linejoin="round"/>')
    for x, y in pts: s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3" fill="{NAVY}"/>')
    for i, p in enumerate(points):  # part buckets: hollow, dashed lead
        if p["curDays"] != p["len"] and p["curDays"] > 0:
            x, y = X(i), Y(p["cur"])
            j = max(k for k in full if k < i) if any(k < i for k in full) else min(k for k in full if k > i)
            s.append(f'<path d="M{X(j):.1f},{Y(points[j]["cur"]):.1f} L{x:.1f},{y:.1f}" stroke="{NAVY}" stroke-width="2" stroke-dasharray="4 4" fill="none"/>')
            s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4" fill="#fff" stroke="{NAVY}" stroke-width="2"/>')
    hi = max(full, key=lambda i: points[i]["cur"]); lo = min(full, key=lambda i: points[i]["cur"])
    for i, word, fill, tc, yy in [(hi, "Highest", NAVY, "#fff", 8), (lo, "Lowest", "#fff", NAVY, H - B + 30)]:
        text = f'{word} {title_word} · {points[i]["label"]} · {rm(points[i]["cur"])}'
        w = len(text) * 6.3 + 34; x = min(max(X(i) - w / 2, 0), W - w)
        if word == "Lowest": yy = Y(points[i]["cur"]) + 14 if Y(points[i]["cur"]) + 40 < H - B else yy
        s.append(f'<line x1="{X(i):.1f}" x2="{X(i):.1f}" y1="{yy+22 if word=="Highest" else yy:.1f}" y2="{Y(points[i]["cur"]):.1f}" stroke="{NAVY}" stroke-dasharray="2 3"/>')
        s.append(f'<rect x="{x:.1f}" y="{yy}" width="{w:.1f}" height="22" rx="11" fill="{fill}" stroke="{NAVY}"/>')
        s.append(f'<circle cx="{x+13:.1f}" cy="{yy+11}" r="4" fill="{GOLD if word=="Highest" else "#fff"}" stroke="{NAVY if word=="Lowest" else GOLD}" stroke-width="1.5"/>')
        s.append(f'<text x="{x+24:.1f}" y="{yy+15}" fill="{tc}" font-weight="600">{html.escape(text)}</text>')
    if hover is not None:
        x = X(hover); s.append(f'<line x1="{x:.1f}" x2="{x:.1f}" y1="{T}" y2="{T+ph}" stroke="{NAVY}" stroke-opacity=".5"/>')
        s.append(f'<circle cx="{x:.1f}" cy="{Y(points[hover]["cur"]):.1f}" r="8" fill="none" stroke="{NAVY}" stroke-width="2"/>')
        s.append(f'<circle cx="{x:.1f}" cy="{Y(points[hover]["prev"]):.1f}" r="7" fill="none" stroke="{RED}" stroke-width="2"/>')
    s.append("</svg>")
    return "\n".join(s)
def readout(p, word):
    ch = (p["cur"] - p["prev"]) / p["prev"]
    days = "" if p["curDays"] == p["len"] else f' · {p["curDays"]} of {p["len"]} days imported'
    return (f'<b>{word} {p["label"]} · {money(p["cur"])}</b> · last year {p["prevLabel"]}: {money(p["prev"])} · '
            f'<b>{"▲" if ch >= 0 else "▼"} {abs(ch)*100:.1f}%</b>{days}')
fmt = lambda d: f"{d.day} {d.strftime('%b')}"
# A) weeks, Mon-Sun (8 Dec 2025 is a Monday); last year = the same week 52 weeks earlier (same weekdays)
weeks = []
d = start
while d <= end:
    days = [d + dt.timedelta(k) for k in range(7) if d + dt.timedelta(k) <= end]
    c, cd, n = bucket(days); pv, pd, _ = bucket([x - dt.timedelta(364) for x in days])
    weeks.append(dict(label=f"{fmt(days[0])} – {fmt(days[-1])}", prevLabel=f"{fmt(days[0]-dt.timedelta(364))} – {fmt(days[-1]-dt.timedelta(364))} {(days[-1]-dt.timedelta(364)).year}",
                      cur=c, curDays=cd, len=n, prev=pv, first=days[0]))
    d += dt.timedelta(7)
weeks = [w for w in weeks if w["curDays"] > 0]
wlabels, seen = [], set()
for i, w in enumerate(weeks):
    m = (w["first"].year, w["first"].month)
    if m not in seen and w["first"].day <= 7: seen.add(m); wlabels.append((i, w["first"].strftime("%b") + (f" {w['first'].year}" if w["first"].month == 1 else "")))
# B) months, last year = the same calendar dates a year earlier
months = []
for y, m in [(2025, 12)] + [(2026, k) for k in range(1, 13)]:
    a = max(dt.date(y, m, 1), start); b = min((dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(1)), end)
    days = [a + dt.timedelta(k) for k in range((b - a).days + 1)]
    c, cd, n = bucket(days); pv, _, _ = bucket([x.replace(year=x.year - 1) for x in days])
    full = a.day == 1 and (b + dt.timedelta(1)).day == 1
    lab = a.strftime("%b %Y") if full else f"{a.day}–{b.day} {a.strftime('%b %Y')}"
    months.append(dict(label=lab, prevLabel=(a.replace(year=a.year-1)).strftime("%b %Y") if full else f"{a.day}–{b.day} {a.strftime('%b')} {a.year-1}", cur=c, curDays=cd if full else -1, len=n, prev=pv))
months = [m for m in months if m["curDays"] != -1]  # whole months only
mlabels = [(i, ["Jan 2026", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"][i]) for i in range(len(months))]
hw = max(range(len(weeks)), key=lambda i: weeks[i]["cur"] if weeks[i]["curDays"] == 7 else 0)
hm = max(range(len(months)), key=lambda i: months[i]["cur"])
legend = lambda word: f'<ul class="lg"><li><i class="ln"></i>Each {word}</li><li><i class="ln red"></i>Last year</li><li><i class="ho"></i>Part {word}</li></ul>'
board = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Sales trend · 1 year made readable</title>
<!-- 2026-12-07, user: make the 1-year view (with Compare) easier to read. Drawn by 08-year-mock.py from the app's own
     Export CSV of the sample shop: 8 Dec 2025 – 7 Dec 2026 and 8 Dec 2024 – 7 Dec 2025. App colours, not app code. -->
<style>
 @font-face {{ font-family: Inter; src: url(inter-latin.woff2) format("woff2"); }}
 body {{ margin:0; padding:40px; background:#eef1f5; font-family:Inter,sans-serif; color:{NAVY}; width:1880px; }}
 h1 {{ font-size:34px; margin:0 0 6px; }} .sub {{ font-size:18px; color:#4b5563; margin:0 0 28px; }}
 .grid {{ display:grid; grid-template-columns:1fr 1fr; gap:36px 40px; }}
 h2 {{ font-size:22px; margin:0 0 12px; display:flex; gap:10px; align-items:center; }}
 .tag {{ font-size:14px; padding:3px 10px; border-radius:999px; background:#dfe3ea; }} .tag.new {{ background:#FFD95A; }}
 .card {{ background:#fff; border-radius:14px; box-shadow:0 2px 10px rgba(23,42,67,.12); padding:18px 20px; }}
 img {{ width:100%; border-radius:14px; box-shadow:0 2px 10px rgba(23,42,67,.12); background:#fff; display:block; }}
 .lg {{ display:flex; gap:18px; list-style:none; padding:0; margin:0 0 6px; font-size:13px; color:#374151; }}
 .lg li {{ display:flex; gap:6px; align-items:center; }} .ln {{ width:18px; border-top:3px solid {NAVY}; border-radius:2px; }}
 .ln.red {{ border-color:{RED}; }} .ho {{ width:7px; height:7px; border-radius:50%; border:2px solid {NAVY}; }}
 .ro {{ background:#f3f5f8; border:1px solid #e3e7ee; border-radius:10px; padding:10px 14px; font-size:14px; line-height:1.5; margin-top:8px; }}
 .seg {{ display:inline-flex; gap:2px; background:#eef1f5; border-radius:10px; padding:3px; font-size:13px; margin-bottom:10px; }}
 .seg span {{ padding:5px 12px; border-radius:8px; color:#4b5563; }} .seg span.on {{ background:#fff; color:{NAVY}; font-weight:600; box-shadow:0 0 0 1px #cfd5df; }}
 p.note {{ font-size:17px; line-height:1.55; margin:12px 0 0; }} ol {{ font-size:18px; line-height:1.6; margin:8px 0 0; padding-left:24px; }}
 .wide {{ grid-column:1/-1; }}
</style></head><body>
<h1>1 year, easier to read: one point per week (or per month)</h1>
<p class="sub">Reports · All products · 1 year (8 Dec 2025 – 7 Dec 2026) · Compare previous period on · sample shop's real numbers.</p>
<div class="grid">
 <div><h2><span class="tag">Now (07)</span> Each day: 365 points, two lines tangled</h2><img src="07-compare-1y.png" alt="Each day"></div>
 <div><h2><span class="tag new">Recommended</span> Each week</h2><div class="card">
   <div class="seg"><span>Each day</span><span class="on">Each week</span><span>Each month</span></div>
   {legend("week")}{chart(weeks, wlabels, "week", hw)}
   <div class="ro">{readout(weeks[hw], "Week")}</div></div>
   <p class="note">52 points: a week's total, Monday to Sunday. Red is the same week last year (same weekdays). Festival weeks stand out as peaks. The week still being imported (30 Nov – 6 Dec, 5 of 7 days) is a hollow dot on a dashed end, so it does not look like a drop.</p></div>
 <div><h2><span class="tag new">Option</span> Each month</h2><div class="card">
   <div class="seg"><span>Each day</span><span>Each week</span><span class="on">Each month</span></div>
   {legend("month").replace('<li><i class="ho"></i>Part month</li>', '')}{chart(months, mlabels, "month", hm)}
   <div class="ro">{readout(months[hm], "Month")}</div></div>
   <p class="note">11 points, whole months only (Jan – Nov 2026): smoothest, but a festival week is mixed into its month, and the part months at the ends (8–31 Dec 2025, 1–7 Dec 2026) are not points, only in the totals above.</p></div>
 <div><h2>How it works</h2><div class="card" style="font-size:17px;line-height:1.6">
   <ol>
    <li>7 days and 1 month: <b>each day</b>, as in design 07.</li>
    <li>6 months and 1 year: <b>each week</b> by default, with a small switch <b>Each day · Each week · Each month</b> above the chart.</li>
    <li>Pointing at a point rings this year and last year and shows the week: its total, last year's same week and the change.</li>
    <li>Highest week and lowest week replace highest and lowest day on these ranges; a part week never counts as the lowest.</li>
    <li>The scale fits both lines, so last year's peak stays inside the chart.</li>
   </ol></div></div>
</div></body></html>"""
(OUT / "08-year-readable.html").write_text(board, encoding="utf-8")
print(len(weeks), "weeks", len(months), "months", weeks[hw]["label"], weeks[-1])
