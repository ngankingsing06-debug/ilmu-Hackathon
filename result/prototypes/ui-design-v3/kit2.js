// PROTOTYPE (throwaway) — v3 helpers on top of kit.js (direction C, result/DESIGN.md).
const stp = (v, cls = '') => `<span class="stp ${cls}"><span>${ic('minus', 2.5)}</span><b>${v}</b><span>${ic('plus', 2.5)}</span></span>`;
const chip = (kind, text) => ({
  fresh: () => `<span class="chip">${ic('check', 3)}${text || 'Looks fresh'}</span>`,
  check: () => `<span class="chip amber">${ic('excl', 2.6)}${text || 'Please check'}</span>`,
  spoiled: () => `<span class="chip red">${ic('x', 3)}${text || 'Looks spoiled'}</span>`,
  line: () => `<span class="chip line">${text}</span>`,
  solid: () => `<span class="chip solid">${text}</span>`,
  plain: () => `<span class="chip">${text}</span>`,
})[kind]();
const undoBar = (text, bottom = 82) => `<div class="undo" style="bottom:${bottom}px"><span>${text}</span><b>Undo</b></div>`;
const photo = (svg, h = 150, vb = '0 0 300 400') => `<div class="photo" style="height:${h}px"><svg viewBox="${vb}" preserveAspectRatio="xMidYMid slice">${svg}</svg></div>`;

const board = ({role, title, en, desc, points = [], ref = '', phones, width = 1440}) => {
  document.body.innerHTML = `<div class="board" style="width:${width}px"><div class="notes">
    <span class="role">${ic(role === 'Staff' ? 'user' : role === 'Demo' ? 'globe' : 'lock')}${role === 'Staff' ? 'Staff (PIN login, cannot see prices)' : role === 'Demo' ? 'Demo · Judges (public URL, sample data)' : 'Owner'}</span>
    <h1>${title}</h1><div class="en">${en}</div><p>${desc}</p>
    <ol>${points.map((p, i) => `<li><b>${i + 1}</b><span>${p}</span></li>`).join('')}</ol>
    <div class="ref">${ref}</div></div><div class="phones">${phones.join('')}</div></div>`;
};
const p1 = (t='P1 · TBD') => `<span class="p1">${t}</span>`;
