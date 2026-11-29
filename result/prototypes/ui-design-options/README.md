# Design direction options (PROTOTYPE, throwaway)

Question: the user asked (2026-11-28) to redesign the app using VoltAgent/awesome-design-md. Which design direction should RotiPilot take?

Status: **waiting for the user to pick** A, B, C (or a mix, or another brand from the collection). After the pick: write `result/DESIGN.md` for RotiPilot, then redo all six flow boards in that direction.

Three variants of the same three screens (staff "check each item", owner "today", owner "what to buy"), switched by `window.THEME`:

| Image | Page | Theme | Reference |
|---|---|---|---|
| `pic/design-options/option-a-warm.png` | `option-a-warm.html` | `sbux` | `design-md/starbucks/DESIGN.md` |
| `pic/design-options/option-b-lime.png` | `option-b-lime.html` | `wise` | `design-md/wise/DESIGN.md` |
| `pic/design-options/option-c-mono.png` | `option-c-mono.html` | `uber` | `design-md/uber/DESIGN.md` |

- `theme.css` holds every colour, radius, shadow and font as CSS variables per theme; `options.js` holds the screens and uses no hard-coded colours. Adding a fourth direction means adding one variable block.
- Fonts load from Google Fonts (Inter, Manrope), so the pages need internet to look right.
- The approved dark + lime version stays in `../ui-design-bakery/` and `pic/01–06` until the user picks.
- Evaluation of the source repo: `result/research/awesome-design-md.md`.
