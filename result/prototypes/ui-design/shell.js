// PROTOTYPE — shared top bar, icons and anime.js entrance motion for the design mockups.
const P = {
  grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  scan:'<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="3.5"/>',
  box:'<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  chef:'<path d="M7 14a4 4 0 1 1 1.2-7.8A4.5 4.5 0 0 1 16 6.2 4 4 0 1 1 17 14"/><path d="M7 14v6h10v-6M7 17h10"/>',
  cart:'<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 2-1.5L21 8H6"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  bell:'<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  arrow:'<path d="M7 17 17 7M8 7h9v9"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  more:'<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  cal:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  cam:'<path d="M3 8a2 2 0 0 1 2-2h2.5L9 4h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="4"/>',
  scale:'<path d="M4 20h16M6 20l2-11h8l2 11"/><circle cx="12" cy="6" r="2.5"/>',
  wa:'<path d="M4 20l1.3-3.8A8 8 0 1 1 8 19z"/><path d="M9 9.5c.3 2.3 2.2 4.3 4.6 4.8l1.2-1.2 2 1"/>',
  send:'<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  edit:'<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  filter:'<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
  minus:'<path d="M5 12h14"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  alert:'<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
};
const ic = (n, sw = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`;
document.querySelectorAll('[data-ic]').forEach(el => { el.innerHTML = ic(el.dataset.ic) + el.innerHTML; });

function topBar(active) {
  const items = [['overview','Overview','grid'],['receiving','Receiving','scan'],['inventory','Inventory','box'],['prep','Prep Plan','chef'],['purchasing','Purchasing','cart']];
  const el = document.getElementById('top');
  if (!el) return;
  el.innerHTML = `
    <div class="logo"><svg viewBox="0 0 24 24" fill="#121214"><path d="M4 19 11 5h2l7 14h-3.4L12 9.6 7.4 19z"/><circle cx="12" cy="16.2" r="1.7" fill="#9bc21a"/></svg></div>
    <div class="brand">Terima <small>Dapur Kita · Demo</small></div>
    <nav class="nav">${items.map(([k,l,i]) => `<a class="${k===active?'on':''}">${ic(i)}${l}</a>`).join('')}</nav>
    <div class="right">
      <div class="icon-btn">${ic('search')}</div>
      <div class="icon-btn">${ic('bell')}<span class="dot"></span></div>
      <div class="avatar">AL</div>
    </div>`;
}

// anime.js entrance motion (skipped with ?static=1 so screenshots show the final state)
window.addEventListener('load', () => {
  const still = new URLSearchParams(location.search).has('static');
  document.querySelectorAll('[data-count]').forEach(el => {
    const end = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), pre = el.dataset.pre || '', suf = el.dataset.suf || '';
    const fmt = v => pre + v.toLocaleString('en-MY', {minimumFractionDigits: dec, maximumFractionDigits: dec}) + suf;
    if (still || !window.anime) { el.textContent = fmt(end); return; }
    const o = {v: 0};
    anime.animate(o, {v: end, duration: 1400, ease: 'outExpo', onUpdate: () => el.textContent = fmt(o.v)});
  });
  if (still || !window.anime) return;
  anime.animate('.card', {opacity: [0, 1], y: [14, 0], duration: 700, delay: anime.stagger(55), ease: 'outCubic'});
  anime.animate('[data-grow]', {scaleY: [0, 1], duration: 900, delay: anime.stagger(45, {start: 250}), ease: 'outBack(1.2)'});
  anime.animate('[data-growx]', {scaleX: [0, 1], duration: 900, delay: anime.stagger(40, {start: 250}), ease: 'outCubic'});
});

// smooth SVG path through points (Catmull-Rom → cubic Bézier)
function smooth(pts){
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i-1] || pts[i], p1 = pts[i], p2 = pts[i+1], p3 = pts[i+2] || p2;
    const c1 = [p1[0] + (p2[0]-p0[0])/6, p1[1] + (p2[1]-p0[1])/6], c2 = [p2[0] - (p3[0]-p1[0])/6, p2[1] - (p3[1]-p1[1])/6];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}
