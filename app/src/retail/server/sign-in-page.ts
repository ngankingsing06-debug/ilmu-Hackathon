import { DEMO_SHOP } from "../../packages/demo-shop/index";

/**
 * The sign-in page the workspace links to (`GET /api/retail/v1/sign-in`): choose Owner or Staff.
 * Plain HTML (no script), in the workspace's own colours (src/app/tokens.css): navy rail, gold
 * accent, the Stockvia mark and the same line icons as the sidebar.
 */
const icon = (d: string, size = 22) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

const ICONS = {
  stockvia: "M3 17h4v4H3zM10 13h4v8h-4zM17 8h4v13h-4zM4 11l6-5 4 2 6-5M16 3h4v4",
  owner: "M4 8h16v11H4zM9 8V5h6v3M4 13h16M11 13v2h2v-2",
  staff: "M9 5H5v16h14V5h-4M9 3h6v4H9zM8.5 12l2 2 4-4M8.5 17h7",
  arrow: "M4 12h15m-6-6 6 6-6 6",
};

export function signInPage({ busy }: { busy: boolean }): string {
  const role = (value: string, title: string, detail: string, glyph: string, primary: boolean) => `
    <form method="post" action="/api/retail/v1/sign-in">
      <input type="hidden" name="role" value="${value}">
      <button type="submit" class="role${primary ? " primary" : ""}">
        <span class="role-icon">${icon(glyph)}</span>
        <span class="role-text"><strong>${title}</strong><span>${detail}</span></span>
        <span class="role-arrow">${icon(ICONS.arrow, 18)}</span>
      </button>
    </form>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in · Stockvia</title>
<link rel="icon" href="/icon.png">
<style>
  :root { --navy: #172A43; --navy-2: #203755; --gold: #FFD95A; --ink: #172033; --muted: #48576A; --line: #DDE3E9; --rail-ink: #DFE7F2;
    color-scheme: light; font-family: "Segoe UI", system-ui, sans-serif; color: var(--ink); -webkit-font-smoothing: antialiased; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: radial-gradient(circle at 20% 0%, var(--navy-2), var(--navy) 60%); }
  main { width: min(440px, 100%); }
  .brand { display: flex; align-items: center; justify-content: center; gap: 11px; margin-bottom: 22px; text-decoration: none; }
  .logo { width: 42px; height: 42px; border-radius: 10px; background: var(--gold); color: var(--navy); display: grid; place-items: center; }
  .brand strong { font-size: 28px; font-weight: 750; letter-spacing: -.05em; color: #fff; }
  .card { background: #fff; border-radius: 16px; padding: 30px 28px 26px; box-shadow: 0 24px 60px rgba(5, 12, 25, .35); }
  h1 { font-size: 24px; letter-spacing: -.02em; margin: 0 0 6px; }
  p.lead { margin: 0 0 22px; color: var(--muted); font-size: 15px; line-height: 1.5; }
  form { margin: 0 0 12px; }
  .role { width: 100%; display: flex; align-items: center; gap: 14px; text-align: left; cursor: pointer; font: inherit; color: var(--ink);
    background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; transition: border-color .15s, box-shadow .15s, transform .15s; }
  .role:hover { border-color: var(--navy); transform: translateY(-1px); }
  .role:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; }
  .role.primary { background: var(--gold); border-color: var(--gold); }
  .role.primary:hover { box-shadow: 0 8px 20px rgba(255, 217, 90, .35); }
  .role-icon { flex: 0 0 auto; width: 44px; height: 44px; border-radius: 10px; display: grid; place-items: center; background: var(--navy); color: var(--gold); }
  .role-text { flex: 1; display: grid; gap: 2px; }
  .role-text strong { font-size: 16px; }
  .role-text span { font-size: 13.5px; color: var(--muted); line-height: 1.4; }
  .role.primary .role-text span { color: #3d4a5c; }
  .role-arrow { color: var(--navy); opacity: .7; }
  .busy { margin: 0 0 16px; background: #FFF6D6; border: 1px solid var(--gold); color: #6b5200; border-radius: 10px; padding: 11px 14px; font-size: 14px; }
</style>
</head>
<body>
<main>
  <div class="brand"><span class="logo">${icon(ICONS.stockvia, 26)}</span><strong>Stockvia</strong></div>
  <div class="card">
    <h1>Sign in</h1>
    <p class="lead">Choose your role to open ${DEMO_SHOP.name}.</p>
    ${busy ? `<p class="busy" role="status">The workspace is busy right now. Please try again in a minute.</p>` : ""}
    ${role("owner", "Owner", "Sales, forecasts, purchasing, suppliers and reports", ICONS.owner, true)}
    ${role("staff", "Staff", "Product catalog, stock levels and write-offs", ICONS.staff, false)}
  </div>
</main>
</body>
</html>`;
}
