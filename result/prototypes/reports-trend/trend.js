// Shared drawing for the Reports trend boards. Every number comes from data.js (data/sample-shop receipts).
// Charts are drawn at their real pixel size (no viewBox scaling), so text stays 12 px on a phone.
const DAY = 864e5, FROM = Date.parse(DATA.from + "T00:00:00Z");
const idx = s => Math.round((Date.parse(s + "T00:00:00Z") - FROM) / DAY);
const dShort = i => new Date(FROM + i * DAY).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dLong = i => new Date(FROM + i * DAY).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const weekday = i => new Date(FROM + i * DAY).getUTCDay();
const money = v => (Math.round(v * 100 + 1e-6) / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = v => Math.round(v).toLocaleString("en-MY");
const kRM = v => "RM " + (v >= 1000 ? (v / 1000).toFixed(1) + "k" : int(v));
const METRIC = { revenue: 0, receipts: 1, units: 2 };
const LABEL = { revenue: "Revenue", receipts: "Receipts", units: "Selling packs" };
const fmt = (m, v) => m === "revenue" ? "RM " + money(v) : int(v);
const fmtShort = (m, v) => m === "revenue" ? kRM(v) : int(v);
const TODAY = DATA.daily.length - 1; // 7 Dec 2026
const WEEKS = 8; // the forecast package looks at the same 8 weeks (packages/forecast/lib/retail.ts)
const WHO = { all: "All customers", walkin: "Shop customers", trade: "Trade orders" };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], WDL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TRADE_COL = { revenue: 3, receipts: 4, units: 8 };

// One series per metric × category × customer type ("walkin" = shop customers: every receipt that is not a trade order).
function series(metric, cat, who = "all") {
  if (cat) {
    const a = DATA.categories[cat], t = DATA.categoriesTrade[cat];
    return who === "all" ? a : who === "trade" ? t : a.map((v, i) => v == null ? null : v - t[i]);
  }
  const m = METRIC[metric], tc = TRADE_COL[metric];
  return DATA.daily.map(r => r == null ? null : who === "all" ? r[m] : who === "trade" ? r[tc] : r[m] - r[tc]);
}
// Change over matched days only: both periods have a POS import that day.
function matched(vals, start, len) {
  let a = 0, b = 0, n = 0;
  for (let i = 0; i < len; i++) { const c = vals[start + i], p = vals[start - len + i]; if (c != null && p != null) { a += c; b += p; n++; } }
  return { pct: b ? (a - b) / b : null, n, diff: a - b };
}
const total = (vals, start, len) => vals.slice(start, start + len).reduce((s, v) => s + (v ?? 0), 0);
const pct = p => p == null ? "—" : (p > 0 ? "▲ +" : "▼ −") + Math.abs(p * 100).toFixed(1) + "%";
// Trailing 7-day average over the days that have a value (needs 4 of the 7).
function rolling(vals) {
  return vals.map((v, i) => {
    if (v == null) return null;
    const w = vals.slice(Math.max(0, i - 6), i + 1).filter(x => x != null);
    return w.length >= 4 ? w.reduce((s, x) => s + x, 0) / w.length : null;
  });
}
// The same weekday over the 8 weeks before day i (days with an import only).
function sameWeekday(vals, i) { return [...Array(WEEKS).keys()].map(w => vals[i - 7 * (w + 1)]).filter(v => v != null); }
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const variance = a => a.length > 1 ? a.reduce((s, v) => s + (v - mean(a)) ** 2, 0) / (a.length - 1) : 0;

// Board stand-in for the forecast package (packages/forecast/lib/retail.ts): each of the next 7 days is the mean of the
// same weekday over the last 8 weeks, with that weekday's sample variance. The 7-day range is the 10%–90% band of the sum:
// sum ∓ 1.28 × √(Σ variance), the same normal rule as demandOver(). In the app, Revenue = Σ product forecast × price and
// Selling packs = Σ product forecast (variance Σ price² × variance); Receipts have no product model, so they use this rule.
function forecast(vals, days = 7) {
  const per = [...Array(days).keys()].map(k => sameWeekday(vals, TODAY + 1 + k));
  const m = per.map(mean), v = per.map(variance), sum = m.reduce((s, x) => s + x, 0), sd = Math.sqrt(v.reduce((s, x) => s + x, 0));
  const last = vals.findLastIndex((x, i) => i <= TODAY && x != null);
  const weeks = [...Array(WEEKS).keys()].map(w => vals.slice(last - 7 * w - 6, last - 7 * w + 1).reduce((t, x) => t + (x ?? 0), 0));
  const lastWeek = vals.slice(last - 6, last + 1).filter(x => x != null);
  return { days: m, sum, lo: Math.max(0, sum - 1.28 * sd), hi: sum + 1.28 * sd, usual: mean(weeks) / 7, recent: mean(lastWeek) };
}
// Why a day was high or low, from its receipts (all-products revenue only).
function why(i) {
  const r = DATA.daily[i]; if (!r) return "";
  const [, , , , , bigN, bigRev, maxR, , , bigTrade] = r;
  if (bigN) return `${bigN} order${bigN > 1 ? "s" : ""} over RM 1,000 made ${kRM(bigRev)}${bigTrade === bigN ? (bigN > 1 ? ", all trade orders" : ", a trade order") : bigTrade ? ` (${bigTrade} trade)` : ""}`;
  return `no order over RM 1,000; the largest was RM ${int(maxR)}`;
}
// Monotone cubic (Fritsch–Carlson): smooth, never overshoots between days.
function monotone(p) {
  const n = p.length; if (n === 1) return `M${p[0][0]},${p[0][1]}`;
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const r = 3 / Math.sqrt(s); t[i] = r * a * m[i]; t[i + 1] = r * b * m[i]; }
  }
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < n - 1; i++) d += ` C${p[i][0] + dx[i] / 3},${p[i][1] + t[i] * dx[i] / 3} ${p[i + 1][0] - dx[i] / 3},${p[i + 1][1] - t[i + 1] * dx[i] / 3} ${p[i + 1][0]},${p[i + 1][1]}`;
  return d;
}
function runs(vals) { const out = []; let r = []; vals.forEach((v, i) => { if (v == null) { if (r.length) out.push(r); r = []; } else r.push(i); }); if (r.length) out.push(r); return out; }
function niceTop(max) { const mag = Math.pow(10, Math.floor(Math.log10(max / 4))); return ([1, 2, 2.5, 5, 10].find(n => n * mag >= max / 4) ?? 10) * mag * 4; }
const axisNum = v => v === 0 ? "0" : v >= 1000 ? v / 1000 + "k" : String(v);
const kShort = (m, v) => m === "revenue" ? (v >= 1000 ? (v / 1000).toFixed(1) + "k" : int(v)) : int(v);
let uid = 0;

/**
 * Draw one trend chart into `el` at `width` × `height` px and return what it showed.
 * opt: start, len, metric, cat, who, compare, forecast (bool), hover (day offset), compact (phone)
 * Rules:
 * - Up to 14 days the main line is each day; longer ranges draw the 7-day average with each day as faint dots.
 * - The forecast (next 7 days) shows when the range ends today and Compare is off.
 * - Highest label above the plot, lowest below it, each with a short leader to its dot. No labels when every day is the
 *   same; a value shared by several days is labelled "on N days" and every such dot is marked. All days 0 = empty state.
 */
function drawTrend(el, width, height, opt) {
  const { start, len, metric = "revenue", cat = null, who = "all", compare = false, hover = null, compact = false } = opt;
  const vals = series(metric, cat, who), win = i => vals[start + i] ?? null;
  const actualDays = [...Array(len).keys()].filter(i => win(i) != null);
  const range = `${dShort(start)} – ${dShort(start + len - 1)}`;
  const empty = msg => { el.innerHTML = `<div style="height:${height}px;display:grid;place-items:center;border:1.5px dashed #C5D2E3;border-radius:12px;color:#536176;font-size:14px;line-height:20px;text-align:center;padding:0 24px">${msg}</div>`; return {}; };
  if (!actualDays.length) return empty(`No sales imported for ${range}.<br>Import a POS export, or pick another period.`);
  if (Math.max(...actualDays.map(win)) === 0) return empty(`No ${cat ?? "sales"}${who === "all" ? "" : " from " + WHO[who].toLowerCase()} sold in ${range}.<br>${actualDays.length} days were imported; every one was 0.`);
  const id = "t" + (++uid), short = len <= 14;
  const showFc = !!opt.forecast && !compare && start + len - 1 === TODAY;
  const fc = showFc ? forecast(vals) : null;
  const ext = showFc ? [...vals.slice(0, TODAY + 1), ...fc.days] : vals; // actual days, then the forecast days
  const roll = rolling(ext), line = i => short ? ext[start + i] ?? null : roll[start + i] ?? null;
  const prevVals = compare ? (short ? vals : rolling(vals)).slice(start - len, start) : [];
  const slots = len + (showFc ? 7 : 0);
  const L = compact ? 40 : 52, R = compact ? 8 : 16;
  const step = slots === 1 ? 0 : (width - L - R) / (slots - 1);
  const X = i => slots === 1 ? L + (width - L - R) / 2 : L + i * step;

  // highest and lowest day, with ties
  const vMax = Math.max(...actualDays.map(win)), vMin = Math.min(...actualDays.map(win));
  const labelled = actualDays.length > 2 && vMax !== vMin;
  const hiDays = labelled ? actualDays.filter(i => win(i) === vMax) : [], loDays = labelled ? actualDays.filter(i => win(i) === vMin) : [];
  const text = (daysOf, word, level) => daysOf.length > 1
    ? `${level ? word[1] : word[0]} · ${fmtShort(metric, daysOf.length ? win(daysOf[0]) : 0)} on ${daysOf.length} days`
    : (level ? word[1] + " " + dShort(start + daysOf[0]) : word[0] + " · " + dLong(start + daysOf[0])) + " · " + fmtShort(metric, win(daysOf[0]));
  const cw = t => t.length * 6.6 + 34;
  const fcText = fc ? `Next 7 days ≈ ${fmtShort(metric, fc.sum)}` : ""; // the likely range is in the forecast tile, not repeated here
  const fcW = fcText.length * 6.6 + 22;
  const fcBox = fc ? { x: Math.max(0, width - R - fcW), w: fcW } : null;
  // place one pill near its day, inside [0, limit]
  const near = (i, w, limit) => Math.min(Math.max(X(i) - w / 2, 0), limit - w);
  let hiBox = null, loBox = null, rows = 1;
  if (labelled && !compact) {
    const lim = fcBox ? fcBox.x - 8 : width - R;
    for (let level = 0; level <= 1 && !hiBox; level++) { const t = text(hiDays, ["Highest", "High"], level), w = cw(t), x = near(hiDays[0], w, lim); if (x >= 0) hiBox = { x, w, t }; }
    if (!hiBox && fcBox) { rows = 2; const t = text(hiDays, ["Highest", "High"], 0), w = cw(t); hiBox = { x: near(hiDays[0], w, width - R), w, t }; }
    for (let level = 0; level <= 1 && !loBox; level++) { const t = text(loDays, ["Lowest", "Low"], level), w = cw(t), x = near(loDays[0], w, width - R); if (x >= 0) loBox = { x, w, t }; }
  }
  const TOP = rows === 2 ? 76 : 48, B = loBox ? 62 : 28, plotH = height - TOP - B;
  const yTop = niceTop(Math.max(...actualDays.map(win), ...prevVals.filter(v => v != null), ...(fc ? [...fc.days, ...roll.slice(TODAY + 1)] : [])) * 1.02);
  const Y = v => TOP + (1 - v / yTop) * plotH;
  let s = `<defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFD95A" stop-opacity=".42"/><stop offset="1" stop-color="#FFD95A" stop-opacity=".02"/></linearGradient>
  <pattern id="${id}h" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#C5D2E3" stroke-width="1.2"/></pattern></defs>`;
  // grid and y axis
  [0, .25, .5, .75, 1].forEach(f => { if (compact && (f === .25 || f === .75)) return; const v = yTop * f;
    s += `<line x1="${L}" x2="${width - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#EEF1F5"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="#66758A">${axisNum(v)}</text>`; });
  // x ticks. Candidates: every day for short ranges ("Tue 1"), Mondays for long ones. The stride is the smallest (1, 2, 3…
  // candidates; 1, 2 or 4 weeks) at which no two labels, and no label and the bold Today label, come closer than 8 px,
  // measured from each label's real width and anchor. Gridlines follow the same ticks.
  const todayX = showFc ? X(TODAY - start) : null;
  const tickText = i => short ? `${WD[weekday(start + i)]} ${new Date(FROM + (start + i) * DAY).getUTCDate()}` : dShort(start + i);
  const anchorOf = x => x - L < 24 ? "start" : width - R - x < 24 ? "end" : "middle";
  const ext0 = (x, w, anchor) => anchor === "start" ? [x, x + w] : anchor === "end" ? [x - w, x] : [x - w / 2, x + w / 2];
  const extOf = i => ext0(X(i), tickText(i).length * 6.7, anchorOf(X(i)));
  const todayExt = todayX == null ? null : ext0(todayX, 40, width - R - todayX < 22 ? "end" : "middle");
  const apart = (a, b) => a[1] + 8 <= b[0] || b[1] + 8 <= a[0];
  const cands = slots === 1 ? [0] : short ? [...Array(slots).keys()] : [...Array(slots).keys()].filter(i => weekday(start + i) === 1);
  let ticks = cands;
  for (const k of short ? [1, 2, 3, 4, 7] : [1, 2, 4, 8]) {
    // anchor the stride on the last candidate so the newest day keeps its label
    ticks = cands.filter((_, n) => (cands.length - 1 - n) % k === 0);
    const vis = ticks.filter(i => !todayExt || apart(extOf(i), todayExt));
    if (vis.every((i, n) => n === 0 || apart(extOf(vis[n - 1]), extOf(i)))) break;
  }
  ticks.forEach(i => { const x = X(i);
    s += `<line x1="${x}" x2="${x}" y1="${TOP}" y2="${TOP + plotH}" stroke="#E7EBF0"/>`;
    if (!todayExt || apart(extOf(i), todayExt)) s += `<text x="${x}" y="${height - 8}" text-anchor="${anchorOf(x)}" font-size="12" fill="#66758A">${tickText(i)}</text>`; });
  // days with no POS import inside the range; a run that reaches today stops at the Today line
  runs([...Array(len).keys()].map(i => win(i) == null ? 1 : null)).forEach(g => {
    const half = slots > 1 ? step / 2 : 0, toToday = start + g.at(-1) === TODAY;
    const x0 = Math.max(L, X(g[0]) - half), x1 = toToday && showFc ? X(g.at(-1)) : Math.min(width - R, X(g.at(-1)) + half);
    s += `<rect x="${x0}" y="${TOP}" width="${x1 - x0}" height="${plotH}" fill="url(#${id}h)"/>`;
    const t = toToday ? "Not imported yet" : "No POS import", w = t.length * 6.6 + 14, lx = (x0 + x1) / 2 - w / 2;
    if (!compact && x1 - x0 >= w + 12) s += `<rect x="${lx}" y="${TOP + 4}" width="${w}" height="20" rx="10" fill="#fff" stroke="#DDE3EB"/><text x="${lx + w / 2}" y="${TOP + 18}" text-anchor="middle" font-size="12" font-weight="600" fill="#536176">${t}</text>`;
  });
  // today: 3 px line (DESIGN.md), bold label in the tick row
  if (todayX != null) {
    const anchor = width - R - todayX < 22 ? "end" : "middle";
    s += `<line x1="${todayX}" x2="${todayX}" y1="${TOP}" y2="${TOP + plotH}" stroke="#172A43" stroke-width="3"/><text x="${todayX}" y="${height - 8}" text-anchor="${anchor}" font-size="12" font-weight="800" fill="#172A43">Today</text>`;
  }
  // forecast: the line carried on (dashed; each day for short ranges, the 7-day average otherwise), each day a hollow gold dot
  if (fc) {
    const ks = [...Array(7).keys()], xs = ks.map(k => X(TODAY - start + 1 + k));
    const pts = ks.map(k => [xs[k], Y(short ? fc.days[k] : roll[TODAY + 1 + k])]);
    s += `<path d="${monotone(pts)}" fill="none" stroke="#B88A00" stroke-width="2.5" stroke-dasharray="6 5" stroke-linecap="round"/>`;
    if (!short) fc.days.forEach((v, k) => s += `<circle cx="${xs[k]}" cy="${Y(v)}" r="3" fill="#fff" stroke="#B88A00" stroke-width="1.5"/>`);
    else pts.forEach(([x, y]) => s += `<circle cx="${x}" cy="${y}" r="3.5" fill="#fff" stroke="#B88A00" stroke-width="2"/>`);
    const py = rows === 2 ? TOP - 66 : TOP - 38, topY = Math.min(...pts.map(p => p[1]), ...fc.days.map(Y));
    const cx = Math.min(Math.max((xs[0] + xs[6]) / 2, fcBox.x + 14), fcBox.x + fcBox.w - 14);
    s += `<path d="M${cx},${topY - 6} V${py + 22}" fill="none" stroke="#B88A00" stroke-width="1" stroke-dasharray="2 3"/>
    <rect x="${fcBox.x}" y="${py}" width="${fcBox.w}" height="22" rx="11" fill="#FFF8DB" stroke="#B88A00"/>
    <text x="${fcBox.x + fcBox.w / 2}" y="${py + 15}" text-anchor="middle" font-size="12" font-weight="700" fill="#7A5C00">${fcText}</text>`;
  }
  // previous period (compare): dashed grey, no fill
  if (compare) runs(prevVals).forEach(r => s += `<path d="${monotone(r.map(i => [X(i), Y(prevVals[i])]))}" fill="none" stroke="#66758A" stroke-width="2" stroke-dasharray="5 4"/>`);
  // each day: faint line and dots (long ranges only; in short ranges the main line is each day)
  if (!short) runs([...Array(len).keys()].map(win)).forEach(r => {
    if (r.length > 1) s += `<polyline points="${r.map(i => X(i) + "," + Y(win(i))).join(" ")}" fill="none" stroke="#DCE3EC" stroke-width="1"/>`;
    r.forEach(i => s += `<circle cx="${X(i)}" cy="${Y(win(i))}" r="${compact ? 2 : 2.5}" fill="#AEBBCC"/>`);
  });
  // main line with the gold fill
  const rr = [...Array(len).keys()].map(i => win(i) == null ? null : line(i));
  runs(rr).forEach(r => { const p = r.map(i => [X(i), Y(rr[i])]), d = monotone(p);
    if (p.length > 1) s += `<path d="${d} L${p.at(-1)[0]},${Y(0)} L${p[0][0]},${Y(0)} Z" fill="url(#${id}g)"/>`;
    s += `<path d="${d}" fill="none" stroke="#172A43" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (short) p.forEach(([x, y]) => s += `<circle cx="${x}" cy="${y}" r="3" fill="#172A43"/>`); });
  if (actualDays.length === 1) { const i = actualDays[0]; s += `<circle cx="${X(i)}" cy="${Y(win(i))}" r="5" fill="#172A43" stroke="#fff" stroke-width="2"/>`; }
  // highest (pill above, leader up) and lowest (pill below the plot, leader down); a tie gets no leader, every tied dot is marked
  const pill = (b, y, hi) => `<rect x="${b.x}" y="${y}" width="${b.w}" height="22" rx="11" fill="${hi ? "#172A43" : "#fff"}" stroke="#172A43"/>
      <circle cx="${b.x + 13}" cy="${y + 11}" r="4" fill="${hi ? "#FFD95A" : "#fff"}" stroke="${hi ? "#FFD95A" : "#172A43"}" stroke-width="1.5"/>
      <text x="${b.x + 24}" y="${y + 15}" font-size="12" font-weight="700" fill="${hi ? "#fff" : "#172A43"}">${b.t}</text>`;
  const lead = d => `<path d="${d}" fill="none" stroke="#172A43" stroke-width="1" stroke-dasharray="2 3"/>`;
  if (hiBox) { const i = hiDays[0], px = X(i), cx = hiBox.x + hiBox.w / 2;
    if (hiDays.length === 1) s += lead(px >= hiBox.x + 14 && px <= hiBox.x + hiBox.w - 14 ? `M${px},${Y(win(i)) - 7} V${TOP - 16}` : `M${px},${Y(win(i)) - 7} V${TOP - 10} H${cx} V${TOP - 16}`);
    s += pill(hiBox, TOP - 38, true); }
  if (loBox) { const i = loDays[0], px = X(i), cx = loBox.x + loBox.w / 2, py = TOP + plotH + 8;
    if (loDays.length === 1) s += lead(px >= loBox.x + 14 && px <= loBox.x + loBox.w - 14 ? `M${px},${Y(win(i)) + 7} V${py}` : `M${px},${Y(win(i)) + 7} V${py - 3} H${cx} V${py}`);
    s += pill(loBox, py, false); }
  // tied dots are marked only up to 3 days; beyond that the pill's "on N days" says it and the markers would bury the line
  if (labelled) [[hiDays, true], [loDays, false]].filter(([ds]) => ds.length <= 3).forEach(([ds, hi]) => ds.forEach(i => s += `<circle cx="${X(i)}" cy="${Y(win(i))}" r="${ds.length > 1 ? 4 : 5}" fill="${hi ? "#FFD95A" : "#fff"}" stroke="#172A43" stroke-width="2"/>`));
  // hover / tap: crosshair and dot only; the readout is a fixed line under the chart (readout())
  if (hover != null && win(hover) != null) {
    const x = X(hover);
    s += `<line x1="${x}" x2="${x}" y1="${TOP}" y2="${TOP + plotH}" stroke="#172A43" opacity=".45"/><circle cx="${x}" cy="${Y(win(hover))}" r="5" fill="#172A43" stroke="#fff" stroke-width="2"/>`;
  }
  el.innerHTML = `<svg width="${width}" height="${height}" style="display:block;overflow:hidden">${s}</svg>`;
  return { hiI: hiDays.length === 1 ? start + hiDays[0] : null, loI: loDays.length === 1 ? start + loDays[0] : null, fc, rolling: roll, short };
}

// The fixed readout under the chart for a hovered or tapped day, in whatever the chart shows (metric × category × customer
// type): the value, the shop/trade split when the chart is not already one of them, the shop's receipts and packs for
// all-products revenue, and the usual same weekday (8 weeks) of the same series.
function readout(dayIndex, info, opt = {}) {
  const { metric = "revenue", cat = null, who = "all" } = opt, vals = series(metric, cat, who), v = vals[dayIndex], r = DATA.daily[dayIndex];
  const f = x => metric === "revenue" ? "RM " + money(x) : int(x) + (metric === "receipts" ? " receipts" : " packs"), fs = x => metric === "revenue" ? kRM(x) : int(x);
  const prev = opt.compareLen ? vals[dayIndex - opt.compareLen] : null, sep = opt.lines ? "<br>" : " · ";
  const what = [cat, who === "all" ? null : WHO[who]].filter(Boolean).join(", ");
  let t = `<b>${dLong(dayIndex)}</b>${what ? " · " + what : ""} · <b>${f(v)}</b>`;
  const extra = [];
  if (metric === "revenue" && !cat && who === "all") extra.push(`${r[1]} receipts · ${int(r[2])} packs`);
  if (who === "all") { const sh = series(metric, cat, "walkin")[dayIndex], tr = series(metric, cat, "trade")[dayIndex]; extra.push(tr ? `shop ${fs(sh)}, trade ${fs(tr)}` : "all shop customers"); }
  if (extra.length) t += sep + extra.join(" · ");
  t += `${sep}<span style="color:#536176">usual ${WD[weekday(dayIndex)]} ${fs(mean(sameWeekday(vals, dayIndex)))}${info.short ? "" : ` · 7-day average ${fs(info.rolling[dayIndex])}`}</span>`;
  if (prev != null) t += `<br><span style="color:#536176">Previous period, ${dLong(dayIndex - opt.compareLen)}: ${f(prev)}</span>`;
  return t;
}

// Sparkline on a shared scale (the caller passes the same max to every card); gaps hatched.
function spark(full, start, len, width, height, max) {
  const vals = full.slice(start, start + len), r7 = rolling(full).slice(start, start + len);
  const id = "s" + (++uid), X = i => 1 + i * (width - 2) / (vals.length - 1), Y = v => 3 + (1 - v / max) * (height - 6);
  let s = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#172A43" stop-opacity=".16"/><stop offset="1" stop-color="#172A43" stop-opacity="0"/></linearGradient>
  <pattern id="${id}h" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="#AEBBCC" stroke-width="1"/></pattern></defs>`;
  runs(vals.map(v => v == null ? 1 : null)).forEach(g => s += `<rect x="${X(g[0]) - 2}" y="0" width="${X(g.at(-1)) - X(g[0]) + 4}" height="${height}" fill="url(#${id}h)"/>`);
  runs(r7).forEach(r => { const p = r.map(i => [X(i), Y(r7[i])]), d = monotone(p);
    s += `<path d="${d} L${p.at(-1)[0]},${height} L${p[0][0]},${height} Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="#172A43" stroke-width="1.75"/>`; });
  return `<svg width="${width}" height="${height}" style="display:block">${s}</svg>`;
}

// The summary: the change on the previous period over matched days, split by customer type first (shop customers and
// trade orders move differently and need different action), then the category that moved most. Trade is the app's rule:
// marked by the POS, or more than 15 products on one receipt. Says so plainly when there is nothing or little to compare.
function summary(start, len, opt = {}) {
  const all = matched(series("revenue"), start, len), sh = matched(series("revenue", null, "walkin"), start, len), tr = matched(series("revenue", null, "trade"), start, len);
  if (!all.n) { const first = DATA.daily.findIndex(r => r != null);
    return `Nothing to compare with yet: sales were first imported on ${dLong(first)}, so the previous ${len} days have no POS import.`; }
  const way = m => m.diff < 0 ? "down" : "up", pc = m => `<b>${way(m)} ${Math.abs(m.pct * 100).toFixed(1)}%</b>`;
  const share = m => all.diff && Math.sign(m.diff) === Math.sign(all.diff) && Math.abs(m.diff) <= Math.abs(all.diff) ? `, ${Math.round(m.diff / all.diff * 100)}% of the ${all.diff < 0 ? "drop" : "rise"}` : "";
  const part = (name, m) => `${name} ${pc(m)} (RM ${int(Math.abs(m.diff))} ${m.diff < 0 ? "less" : "more"}${share(m)})`;
  const [a, b] = Math.abs(tr.diff) >= Math.abs(sh.diff) ? [["trade orders", tr], ["shop customers", sh]] : [["shop customers", sh], ["trade orders", tr]];
  const few = all.n < 7 ? ` Only ${all.n} day${all.n > 1 ? "s" : ""} can be compared, so read this loosely.` : "";
  const brief = (name, m) => `${name} ${pct(m.pct).replace("▲ ", "").replace("▼ ", "")}${share(m).replace(", ", " (") + (share(m) ? ")" : "")}`;
  if (opt.short) return `Revenue is ${pc(all)}: ${brief(a[0], a[1])}, ${brief(b[0], b[1])}.${few}`;
  const cats = Object.keys(DATA.categories).map(c => ({ c, m: matched(DATA.categories[c], start, len) }));
  const mover = all.diff < 0 ? cats.reduce((x, y) => y.m.diff < x.m.diff ? y : x) : cats.reduce((x, y) => y.m.diff > x.m.diff ? y : x);
  return `Revenue is ${pc(all)} vs the previous ${len} days (${all.n} days with a POS import in both): ${part(a[0], a[1])}; ${part(b[0], b[1])}. ` +
    `Biggest category ${mover.m.diff < 0 ? "drop" : "rise"}: <b>${mover.c}</b>, RM ${int(Math.abs(mover.m.diff))} ${mover.m.diff < 0 ? "less" : "more"}.${few}`;
}

// How many receipts counted as trade only by the 15-product rule (the POS did not mark them).
function unmarkedTrade(start, len) {
  let n = 0, all = 0; for (let i = start; i < start + len; i++) { const r = DATA.daily[i]; if (r) { n += r[9]; all += r[4]; } }
  return { n, all };
}

// The customer-type control: each segment carries its own change, so the split is read before anything is tapped.
function whoControl(start, len, on = "all", metric = "revenue", cls = "who") {
  return `<div class="${cls}">` + Object.keys(WHO).map(k => { const m = matched(series(metric, null, k), start, len);
    return `<span class="${k === on ? "on" : ""}">${WHO[k]} <i>${m.n ? pct(m.pct) : "no earlier data"}</i></span>`; }).join("") + `</div>`;
}

// Table view of the same days (the accessible alternative to the chart).
function table(start, len, rowsShown = len) {
  const head = `<tr><th>Day</th><th>Revenue</th><th>Shop</th><th>Trade</th><th>Receipts</th><th>Packs</th><th>Usual weekday</th></tr>`;
  const body = [...Array(len).keys()].reverse().slice(0, rowsShown).map(k => { const i = start + k, r = DATA.daily[i];
    if (!r) return `<tr class="gap"><td>${dLong(i)}</td><td colspan="6">Not imported</td></tr>`;
    return `<tr><td>${dLong(i)}</td><td>RM ${money(r[0])}</td><td>${kRM(r[0] - r[3])}</td><td>${r[3] ? kRM(r[3]) : "—"}</td><td>${r[1]}</td><td>${int(r[2])}</td><td>${kRM(mean(sameWeekday(series("revenue"), i)))}</td></tr>`; }).join("");
  return `<table class="tv">${head}${body}</table>`;
}
