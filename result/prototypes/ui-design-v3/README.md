# RotiPilot UI mockups — v3, direction C (PROTOTYPE, throwaway)

Question: what do the 6 daily-flow screens look like in direction C (black & white, `result/DESIGN.md`), with the interaction rules from `result/interaction-design.md` v3?

Status: 2026-11-29 autorun (user said: put images in `pic/` and go on without waiting, grilling-log Q25). Replaces `../ui-design-bakery/` (v2 dark + lime, images moved to `pic/v2-dark-lime/`).

| Image | Who | Screens | New interaction details shown |
|---|---|---|---|
| `pic/01-staff-morning.png` | Staff | Login · Staff home · Bake plan | demo-store entry, "Not Aina? Switch", reason required, extra batch note |
| `pic/02-receive-scan.png` | Staff | Invoice photo · Invoice read · Photograph goods | system camera + gallery + skip, amber mismatch with equal buttons, add item, per-item AI status, weigh while waiting |
| `pic/03-receive-confirm.png` (1800 wide, 4 phones) | Staff | Spoiled card with actions · Collapsed + undo + spot check · Expiry · Done | photo + numbered text locations (no boxes), Needs Inspection, P0 spot check (open photo first), Retake, return: driver / claim later, staff time |
| `pic/04-owner-evening.png` | Owner | Today · Sell-out · Insights | exceptions first, today's hand checks (P0), stock entry; Slowing down + Bundle tagged "P1 · TBD" |
| `pic/05-owner-plan-orders.png` | Owner | Bake plan · What to buy · Messages | real consequence of an edit ("Tomorrow: 60 egg tarts · −RM 3.10") |
| `pic/06-owner-send-track.png` | Owner | Confirm send · Did it go out? · Orders | no default button, AskSent 4 options, supplier reply choices, auto Delivered/Inspected, returned on delivery |
| `pic/07-demo-store.png` | Demo (judges) | Pick a role · Sample photo · Mark as sent | demo banner + Reset, sample photos with saved ILMU answers, Mark as sent skips AskSent |

- `style.css` = DESIGN.md tokens. `kit.js` = icons/drawings copied from the v2 kit (motion removed, no AI boxes). `kit2.js` = v3 helpers.
- Render: Python playwright, 1440×900 @2x (board 03: 1800×900), `?static=1` (scratchpad `shot.py`).
- All data made up, same story as v2 (INV-58213 RM 426.50, RT-0012 RM 7.00 = 1 punnet strawberries; the 2 cracked eggs went back with the driver as RT-0011, kaya roll sold out 2pm, RM 374.50 order).
- Red appears only on spoiled/reject/return; amber only on Needs Inspection (invoice mismatch counts as "please check").

- v3.1 (same day, design review round 1): contrast fixes (`--red-ink`, `--gray-500`), receiving list layout (56px card buttons + fixed 72px Next, disabled until all decided), undo bar on 03, per-item return method, Retake on every card, `!` icon only for Needs Inspection, board 07 added. Mock phone screen is 312px wide for a 375px design, so 46px here ≈ 56px and 60px ≈ 72px.

- v3.2 (design review round 2): egg card gets equal 56px "Reject 2" / "Accept all 300" + zoomable photo + Change count, decided cards collapse to one line (undo bar "Rejected 2 eggs"); every tappable ≥ 40px here (= 48px real): name chips, Switch, reason chips, Retake/Change, date shortcuts, back button, toggles, Reset now; text ≥ 10px here (= 12px real); struck-through numbers and "0" use `--gray-600`; Today's checks = "5 items checked by hand · staff overruled the AI 0 times"; sales 308 of 323 sold; flour sum 88 + 5 − 62 − 0; `/r/<id>` tagged P2; live camera in 07 tagged awaiting user decision.
