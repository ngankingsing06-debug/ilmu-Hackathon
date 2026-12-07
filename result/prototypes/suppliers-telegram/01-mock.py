# Design mockups: Suppliers on Telegram only (user 2026-12-07: "订货的货源都变成 telegram，不要 whatsapp").
# Opens the live owner pages and edits the DOM into the proposed design, then screenshots them into pic/suppliers-telegram/.
# Usage: python -I 01-mock.py <cookie file> <qr.svg> <out dir>
# The cookie file holds "stockvia-session=…; stockvia-device=…" for an Owner session (never committed).
import sys, os
from playwright.sync_api import sync_playwright

cookie_file, qr_file, out = sys.argv[1:4]
base = "https://stockvia-app.vercel.app"
pairs = dict(p.split("=", 1) for p in open(cookie_file).read().strip().split("; "))
qr = open(qr_file).read()

LIST_JS = r"""
(qr) => {
  const caption = [...document.querySelectorAll('.suppliers-page > p.caption')][0];
  caption.textContent = "Stockvia talks to Suppliers on Telegram only. Each Supplier taps their own link once; until then, what you send them waits here.";
  const cards = [...document.querySelectorAll('li.supplier-card')];
  const notTapped = (card, waiting) => {
    card.querySelectorAll('p.caption')[1].textContent = "Messages to them wait here until they tap their link, then go out on Telegram by themselves.";
    const form = card.querySelector('form.supplier-link');
    form.innerHTML = '<button type="button" class="btn primary sm">Make their Telegram link ›</button>';
    if (waiting) card.querySelector('.supplier-card-foot').insertAdjacentHTML('beforeend', `<span class="chip line-chip" style="align-self:center">${waiting}</span>`);
  };
  // 1. Link made: the QR to scan face to face, or the link to send any way.
  const made = cards[0];
  made.querySelectorAll('p.caption')[1].remove();
  made.querySelector('form.supplier-link').outerHTML = `
    <style>.tg-link{display:grid;grid-template-columns:168px 1fr;gap:18px;align-items:start;padding:14px;border:1px solid #dde3ea;border-radius:12px;background:#fff;margin:10px 0}.tg-link .tg-row{display:flex;gap:8px;flex-wrap:wrap}.tg-link .tg-row .btn{width:auto;padding-inline:22px}@media (max-width:600px){.tg-link{grid-template-columns:1fr}.tg-link .tg-qr{justify-self:center}}</style><div class="supplier-link tg-link">
      <div class="tg-qr" style="width:168px;height:168px">${qr}</div>
      <div style="display:grid;gap:8px">
        <b style="font-size:15px">Their Telegram link</b>
        <p class="enrol-link" style="margin:0;font-family:ui-monospace,monospace;font-size:13px;word-break:break-all">https://t.me/NewUnionBot?start=k7Qm2xPa9cWdR4</p>
        <div class="tg-row"><button type="button" class="btn primary sm">Copy link</button><button type="button" class="btn sm">Share…</button></div>
        <p class="caption" style="margin:0">Let them scan the code with their phone camera, or send the link any way you like. It works once, only for Alat Bakeri Global. When they tap it and press Start, they show here as Telegram ✓.</p>
        <p class="caption" style="margin:0">Link made today · 4:40 pm. 1 message waits for them.</p>
      </div>
    </div>`;
  made.querySelector('.supplier-card-foot').insertAdjacentHTML('beforeend', '<button type="button" class="chip-select line">Cancel the link</button>');
  // 2–5. Not tapped yet.
  notTapped(cards[1]);
  notTapped(cards[2], "1 message waiting");
  notTapped(cards[3]);
  notTapped(cards[4]);
  // 6. Connected.
  const done = cards[5];
  done.classList.remove('focus');
  done.querySelector('.connection-head .chip').outerHTML = '<span class="chip solid">Telegram ✓</span>';
  done.querySelectorAll('p.caption')[1].textContent = "Tapped by Ah Seng on Telegram";
  done.querySelector('form.supplier-link').remove();
  // Track records: no WhatsApp line.
  for (const el of document.querySelectorAll('.suppliers-page *')) {
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.textContent.includes('WhatsApp (you send): cannot be allowed')) {
        const sejuk = el.closest('li, .card')?.textContent.includes('Sejuk');
        node.textContent = node.textContent.replace('WhatsApp (you send): cannot be allowed', sejuk ? 'Telegram ✓' : 'Not on Telegram yet: cannot be allowed');
      }
    }
  }
}
"""

THREAD_JS = r"""
() => {
  document.querySelector('h1').textContent = 'Kakao Prima Trading · Telegram';
  const notes = [...document.querySelectorAll('.demo-note')];
  notes[0].innerHTML = 'Kakao Prima Trading has not tapped their Telegram link yet. What you send waits here and goes out on Telegram the moment they tap it. <a class="btn sm" style="margin-left:8px" href="#">Show their link ›</a>';
  const empty = [...document.querySelectorAll('p.caption')].find(p => p.textContent.startsWith('No messages'));
  empty.outerHTML = `
    <ol class="supplier-thread" style="list-style:none;padding:0;display:grid;gap:10px">
      <li style="justify-self:end;max-width:72%;background:#fff;border:1px dashed #9aa7b6;border-radius:14px 14px 4px 14px;padding:12px 14px">
        <p style="margin:0 0 6px">Hi Kakao Prima, may I have your price for 6 × Kakao Mas Cocoa powder 1 kg and 4 × Kakao Mas Dark compound chocolate 1 kg, delivered by Fri 11 Dec?</p>
        <p class="caption" style="margin:0">Stockvia · today 4:42 pm · <b>Waiting</b>: goes out on Telegram when they tap their link · <a href="#">Cancel</a></p>
      </li>
    </ol>`;
}
"""

READY_JS = r"""
() => {
  const empty = [...document.querySelectorAll('p.caption')].find(p => p.textContent.startsWith('No quotes yet'));
  empty.outerHTML = `
    <ul style="list-style:none;padding:0;margin:0;display:grid;gap:12px">
      <li class="card white" style="padding:16px 18px;display:grid;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center"><b>Kakao Prima Trading</b><span class="chip line-chip">Link not tapped</span></div>
        <p style="margin:0">Quote request · Kakao Mas Cocoa powder 1 kg × 6, Kakao Mas Dark compound chocolate 1 kg × 4</p>
        <p class="caption" style="margin:0">Waiting for Kakao Prima Trading to tap their Telegram link. It goes out on Telegram by itself after that, and their reply shows here.</p>
        <div style="display:flex;gap:8px"><a class="btn primary sm" href="#">Show their link ›</a><button type="button" class="btn sm">Cancel request</button></div>
      </li>
      <li class="card white" style="padding:16px 18px;display:grid;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center"><b>Sejuk Dairy Supplies</b><span class="chip solid">Telegram ✓</span></div>
        <p style="margin:0">Quote request · Lembu Emas Unsalted butter 250 g × 24</p>
        <p class="caption" style="margin:0">Sent on Telegram · today 4:42 pm · waiting for their reply.</p>
      </li>
    </ul>`;
}
"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for name, width, height in [("01-suppliers-desktop", 1280, 900), ("02-suppliers-phone", 390, 844)]:
        ctx = b.new_context(viewport={"width": width, "height": height}, device_scale_factor=2 if width < 500 else 1)
        ctx.add_cookies([{"name": k, "value": v, "domain": "stockvia-app.vercel.app", "path": "/", "secure": True, "httpOnly": True} for k, v in pairs.items()])
        page = ctx.new_page()
        page.goto(base + "/owner/suppliers", wait_until="networkidle")
        page.evaluate(LIST_JS, qr)
        if width < 500:
            page.locator("li.supplier-card").first.screenshot(path=os.path.join(out, f"{name}.png"))
        else:
            page.screenshot(path=os.path.join(out, f"{name}.png"), full_page=True)
        ctx.close()
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    ctx.add_cookies([{"name": k, "value": v, "domain": "stockvia-app.vercel.app", "path": "/", "secure": True, "httpOnly": True} for k, v in pairs.items()])
    page = ctx.new_page()
    page.goto(base + "/owner/suppliers/3", wait_until="networkidle")
    page.evaluate(THREAD_JS)
    page.screenshot(path=os.path.join(out, "03-thread-waiting.png"), full_page=True)
    page.goto(base + "/owner/ready", wait_until="networkidle")
    page.evaluate(READY_JS)
    page.screenshot(path=os.path.join(out, "04-ready-waiting.png"), full_page=True)
    b.close()
print("done")
