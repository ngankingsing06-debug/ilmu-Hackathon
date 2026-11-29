# UI design mockups (PROTOTYPE, throwaway)

Question: what should the app look like, in the dark + lime style of the reference the user provided (2026-11-28)?

Status: **superseded** (2026-11-28) by the bakery version in `../ui-design-bakery/`. Images moved to `pic/v1-restaurant/`.

| Page | HTML | Image |
|---|---|---|
| Dashboard (today's overview) | `01-dashboard.html` | `pic/v1-restaurant/01-dashboard.png` |
| Receiving (camera + scale + reject evidence) | `02-receiving.html` | `pic/v1-restaurant/02-receiving.png` |
| Inventory (stock, usage check, movements) | `03-inventory.html` | `pic/v1-restaurant/03-inventory.png` |
| Prep plan for tomorrow (forecast + reasons) | `04-prep-plan.html` | `pic/v1-restaurant/04-prep-plan.png` |
| Purchasing (editable draft, confirm & send) | `05-purchasing.html` | `pic/v1-restaurant/05-purchasing.png` |
| Phone receiving flow (3 steps) | `06-mobile-receiving.html` | `pic/v1-restaurant/06-mobile-receiving.png` |

- Double-click an HTML file to open it: numbers count up and bars grow in, using anime.js v4.5.0 (`anime.umd.min.js`, copied from `skills/frontend/graphics-and-motion/anime.js/dist/bundles/`, MIT). Add `?static=1` to skip the motion.
- PNGs are rendered at 1440×900 @2x with the local Python playwright.
- All data is made up for the demo (the restaurant "Dapur Kita", suppliers, prices). "Terima" is a placeholder app name.
- Design tokens are in `style.css`: background `#070708`/`#121214`, cards `#1b1b1e`, accent lime `#d6f84c`, coral `#ff7a59` for rejected, amber `#ffc24b` for unclear, hatched bars for past/reference values.
