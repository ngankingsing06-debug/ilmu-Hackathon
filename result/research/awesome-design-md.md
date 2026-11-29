# awesome-design-md evaluation (2026-11-28)

The user asked by name to use this repository to redesign the app and the frontend. Conclusion: **usable, as a reference for design specs, without copying the brands.**

## Facts found (source: the repository itself, read with `gh api`)

| Item | Details |
|---|---|
| Repository | https://github.com/VoltAgent/awesome-design-md |
| License | MIT (repository `LICENSE`) |
| Last updated | 2026-10-28, commit `fcc7028` |
| Stars | About 129,500 |
| Contents | `design-md/<brand>/DESIGN.md`, 84 brands in total, each about 25–40 KB of Markdown |
| What it is | Design specs compiled from the CSS of public websites: colours and what they are used for, type hierarchy, button/card/input styles, spacing, shadows, dos and don'ts. The format comes from Google Stitch's DESIGN.md |
| What it is not | Not code, not a component library; nothing to install, no dependencies |
| Note | The `README.md` in each brand folder says "moved to getdesign.md", but the full content of `DESIGN.md` is still in the repository (checked for three: starbucks, wise, uber) |

The README's disclaimer: the content is publicly visible CSS values, and the repository does not own any brand's visual identity.

## How to use it (our approach)

- Borrow only the design rules (division of roles between colours, corner radius, layering, button states); **do not use their names, logos or proprietary fonts**. The fonts in the three specs (SoDoSans, Wise Sans, UberMove) are not public, and the specs themselves suggest Inter or Manrope as substitutes; we do the same.
- Once a direction is chosen, write our own `DESIGN.md` (RotiPilot) in `result/`, with the colours adjusted to our own, and ILMUcode then follows it when writing the frontend.
- The specs were compiled from **marketing websites**, not from apps. The Uber spec says explicitly that it has no error/success/warning colours, so for a screen like goods-receiving Inspection, which has to flag bad goods, we need to add our own status colours. (Inference: other brands' specs may also lack in-app states and form details; check when we use them.)

## The three read

| Direction | File | Key points |
|---|---|---|
| A | `design-md/starbucks/DESIGN.md` | Warm beige background `#f2f0eb`; four shades of green, each with its own role; fully rounded 50px buttons; 12px cards with a very faint double-layer shadow; floating round primary button |
| B | `design-md/wise/DESIGN.md` | Grey-green background `#e8ebe6` with white cards; the single accent colour, fluorescent green `#9fe870`, is used only on the primary button; heading weight 900; 24px corner radius on cards and buttons; a full set of success/warning/error colours |
| C | `design-md/uber/DESIGN.md` | Only black, white and grey; everything clickable is pill-shaped; 16px cards; no shadow by default; no second accent colour allowed |

Comparison images of the three directions are in `pic/design-options/`, and the source files are in `prototypes/ui-design-options/`.
