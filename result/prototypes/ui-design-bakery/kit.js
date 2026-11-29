// PROTOTYPE — shared building blocks for the RotiPilot bakery mockups.
const P = {
  home:'<path d="M3 11 12 4l9 7v8a2 2 0 0 1-2 2h-4v-6H9v6H5a2 2 0 0 1-2-2z"/>',
  scan:'<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="3.5"/>',
  bread:'<path d="M5 20V11a4 4 0 0 1-1-7.5C6 2 9 2.5 12 2.5s6-.5 8 1A4 4 0 0 1 19 11v9z"/><path d="M9 9v6M15 9v6"/>',
  cart:'<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 2-1.5L21 8H6"/>',
  chart:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  back:'<path d="m15 18-6-6 6-6"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', minus:'<path d="M5 12h14"/>',
  arrow:'<path d="M7 17 17 7M8 7h9v9"/>', right:'<path d="m9 6 6 6-6 6"/>',
  lock:'<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  wa:'<path d="M4 20l1.3-3.8A8 8 0 1 1 8 19z"/><path d="M9 9.5c.3 2.3 2.2 4.3 4.6 4.8l1.2-1.2 2 1"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  receipt:'<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  cam:'<path d="M3 8a2 2 0 0 1 2-2h2.5L9 4h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="4"/>',
  tag:'<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  sparkle:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  send:'<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
  edit:'<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  more:'<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  alert:'<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
};
const ic = (n, sw = 1.9) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`;

const hdr = (t, s, {back = true, x = false, right = ''} = {}) =>
  `<div class="hd">${back ? `<span class="mini">${ic(x ? 'x' : 'back')}</span>` : ''}<div><div class="t">${t}</div>${s ? `<div class="s">${s}</div>` : ''}</div><div class="r">${right}</div></div>`;

const stepsBar = (i, labels = ['Invoice', 'Goods', 'Labels', 'Confirm']) =>
  `<div class="steps">${labels.map((l, k) => `<span class="${k < i ? 'done' : k === i ? 'on' : ''}">${k + 1} · ${l}</span>`).join('')}</div>`;

const TABS = {
  owner: [['home', 'Today'], ['scan', 'Receive'], ['bread', 'Bake plan'], ['cart', 'Orders'], ['chart', 'Insights']],
  staff: [['home', 'Today'], ['scan', 'Receive'], ['bread', 'Bake plan']],
};
const tabbar = (role, on) => `<div class="tabbar">${TABS[role].map(([i, l]) => `<a class="${l === on ? 'on' : ''}">${ic(i)}${l}</a>`).join('')}</div>`;

const phone = ({time = '08:30', body = '', tab = '', cap = '', n = '', overlay = ''}) =>
  `<div class="pw"><div class="ph"><div class="scr"><div class="notch"></div><div class="sb"><span>${time}</span><span>●●● 5G ▮</span></div>${body}${tab}${overlay}</div></div><div class="cap">${n ? `<b>${n}</b>` : ''}${cap}</div></div>`;

const board = ({role, title, en, desc, points = [], ref = '', phones}) => {
  document.body.innerHTML = `<div class="board"><div class="notes">
    <span class="role ${role === 'Staff' ? 'staff' : ''}">${ic(role === 'Staff' ? 'user' : 'lock')}${role === 'Staff' ? 'Staff (PIN login, cannot see prices)' : 'Owner'}</span>
    <h1>${title}</h1><div class="en">${en}</div><p>${desc}</p>
    <ol>${points.map((p, i) => `<li><b>${i + 1}</b><span>${p}</span></li>`).join('')}</ol>
    <div class="ref">${ref}</div></div><div class="phones">${phones.join('')}</div></div>`;
  document.querySelectorAll('.notes .role svg').forEach(s => { s.style.width = '13px'; s.style.height = '13px'; });
};

// ---------- drawings (SVG strings) ----------
let _seed = 5; const rnd = () => (_seed = (_seed * 9301 + 49297) % 233280) / 233280;

// egg tray: 6 x 5 eggs, `cracked` = list of "r-c"
function eggTray({cracked = [], boxes = true} = {}) {
  let s = `<defs><radialGradient id="egg" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#f6e3c8"/><stop offset=".6" stop-color="#d9b48a"/><stop offset="1" stop-color="#a77d55"/></radialGradient>
  <radialGradient id="yolk" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f2b233"/><stop offset="1" stop-color="#f2b233" stop-opacity="0"/></radialGradient>
  <radialGradient id="vig" r="75%"><stop offset=".55" stop-opacity="0"/><stop offset="1" stop-opacity=".7"/></radialGradient></defs>
  <rect width="300" height="400" fill="#5d5548"/><rect x="14" y="20" width="272" height="360" rx="14" fill="#b3a58e"/>`;
  const at = {};
  for (let r = 0; r < 6; r++) for (let c = 0; c < 5; c++) {
    const x = 44 + c * 53, y = 52 + r * 57;
    s += `<ellipse cx="${x}" cy="${y + 4}" rx="25" ry="23" fill="#9d8f78"/>`;
    s += `<ellipse cx="${x + (rnd() - .5) * 3}" cy="${y}" rx="${19 + rnd() * 2}" ry="${23 + rnd() * 2}" fill="url(#egg)"/>`;
    s += `<ellipse cx="${x - 6}" cy="${y - 9}" rx="5" ry="3" fill="#fff" opacity=".35"/>`;
    at[r + '-' + c] = [x, y];
  }
  cracked.forEach(k => { const [x, y] = at[k];
    s += `<path d="M${x - 14},${y - 4} l7,5 l5,-6 l6,7 l5,-5 l6,4" stroke="#4a3622" stroke-width="2" fill="none"/><path d="M${x - 2},${y + 1} l-3,10 M${x + 11},${y + 2} l2,9" stroke="#4a3622" stroke-width="1.6"/><ellipse cx="${x + 2}" cy="${y + 20}" rx="16" ry="7" fill="url(#yolk)"/>`; });
  s += `<rect width="300" height="400" fill="url(#vig)"/>`;
  if (boxes) cracked.forEach(k => { const [x, y] = at[k];
    s += `<rect x="${x - 27}" y="${y - 30}" width="54" height="62" rx="10" fill="none" stroke="#ff7a59" stroke-width="2.5"/><rect x="${x - 27}" y="${y - 50}" width="58" height="17" rx="8.5" fill="#ff7a59"/><text x="${x - 20}" y="${y - 38}" font-size="10.5" font-weight="700" font-family="Segoe UI" fill="#2a0b03">cracked</text>`; });
  return s;
}

// supplier invoice on a counter
function invoice({boxes = true} = {}) {
  const L = [['Eggs grade A (tray 30)', '10', '13.50', '135.00'], ['Fresh cream 1 L', '5', '17.50', '87.50'], ['Butter unsalted 5 kg', '1', '148.00', '148.00'], ['Strawberries 250 g', '8', '7.00', '56.00']];
  let s = `<rect width="300" height="400" fill="#3a3530"/><g transform="rotate(-3 150 200)"><rect x="26" y="28" width="250" height="340" rx="4" fill="#f4f1ea"/>
  <text x="44" y="62" font-family="Georgia" font-size="13" font-weight="700" fill="#222">BAKERS' MART TRADING</text>
  <text x="44" y="77" font-family="Segoe UI" font-size="8" fill="#666">No. 12, Jalan Industri 3 · Tel 03-0000 0000</text>
  <text x="44" y="102" font-family="Segoe UI" font-size="11" font-weight="700" fill="#222">INVOICE  INV-58213</text>
  <text x="190" y="102" font-family="Segoe UI" font-size="8.5" fill="#444">30/11/2026</text>
  <line x1="44" x2="258" y1="114" y2="114" stroke="#999"/>`;
  L.forEach(([d, q, u, t], i) => { const y = 134 + i * 26;
    s += `<text x="44" y="${y}" font-family="Segoe UI" font-size="8.6" fill="#222">${d}</text><text x="170" y="${y}" font-family="Segoe UI" font-size="8.6" fill="#222">${q}</text><text x="192" y="${y}" font-family="Segoe UI" font-size="8.6" fill="#222">${u}</text><text x="226" y="${y}" font-family="Segoe UI" font-size="8.6" fill="#222">${t}</text>`;
    if (boxes) s += `<rect x="40" y="${y - 12}" width="222" height="17" rx="3" fill="${i === 1 ? 'rgba(255,194,75,.22)' : 'rgba(214,248,76,.16)'}" stroke="${i === 1 ? '#ffc24b' : '#b5d23a'}" stroke-width="1.3"/>`; });
  s += `<line x1="44" x2="258" y1="238" y2="238" stroke="#999"/><text x="170" y="258" font-family="Segoe UI" font-size="10" font-weight="700" fill="#222">TOTAL  RM 426.50</text>
  <path d="M60 310 q20 -20 40 0 t40 0" stroke="#2a4a9a" stroke-width="1.5" fill="none"/><text x="44" y="340" font-family="Segoe UI" font-size="7.5" fill="#888">Received by: __________</text></g>
  <rect width="300" height="400" fill="url(#vig2)"/><defs><radialGradient id="vig2" r="75%"><stop offset=".6" stop-opacity="0"/><stop offset="1" stop-opacity=".55"/></radialGradient></defs>`;
  if (boxes) s += `<rect x="20" y="16" width="262" height="368" rx="10" fill="none" stroke="#d6f84c" stroke-width="2.5" stroke-dasharray="14 8"/>`;
  return s;
}

// fresh cream carton with expiry label
function carton() {
  return `<defs><linearGradient id="ct" x1="0" x2="1"><stop offset="0" stop-color="#e9eef4"/><stop offset="1" stop-color="#c3ccd6"/></linearGradient></defs>
  <rect width="300" height="400" fill="#2f3a44"/><rect x="0" y="300" width="300" height="100" fill="#26303a"/>
  <path d="M70 120 l40 -50 h80 l40 50 v250 h-160z" fill="url(#ct)"/><path d="M110 70 h80 l-8 -20 h-64z" fill="#dfe5ec"/>
  <rect x="70" y="150" width="160" height="70" fill="#2b6cb0"/><text x="150" y="185" text-anchor="middle" font-family="Georgia" font-size="18" font-weight="700" fill="#fff">FRESH CREAM</text>
  <text x="150" y="206" text-anchor="middle" font-family="Segoe UI" font-size="10" fill="#cfe2ff">Whipping · 35% fat · 1 L</text>
  <rect x="96" y="250" width="108" height="40" rx="3" fill="#fff"/><text x="150" y="266" text-anchor="middle" font-family="Consolas,monospace" font-size="10" fill="#111">EXP 03.12.26</text>
  <text x="150" y="281" text-anchor="middle" font-family="Consolas,monospace" font-size="8.5" fill="#333">LOT B4471 0215</text>
  <rect x="88" y="242" width="124" height="56" rx="8" fill="none" stroke="#d6f84c" stroke-width="2.5"/>
  <rect x="88" y="222" width="96" height="17" rx="8.5" fill="#d6f84c"/><text x="96" y="234" font-family="Segoe UI" font-size="10.5" font-weight="700" fill="#141a00">3 Dec 2026 · 0.96</text>`;
}

// motion (anime.js), skipped with ?static=1
window.addEventListener('load', () => {
  if (new URLSearchParams(location.search).has('static') || !window.anime) return;
  anime.animate('.ph', {opacity: [0, 1], y: [24, 0], duration: 700, delay: anime.stagger(120), ease: 'outCubic'});
  anime.animate('[data-grow]', {scaleY: [0, 1], duration: 800, delay: anime.stagger(40, {start: 400}), ease: 'outBack(1.2)'});
  anime.animate('[data-growx]', {scaleX: [0, 1], duration: 800, delay: anime.stagger(40, {start: 400}), ease: 'outCubic'});
});
