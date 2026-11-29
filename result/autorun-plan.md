# Automatic run plan (scheduled by the user 2026-11-28 23:40)

When the scheduled task fires, follow this file. Every round starts with the "Quota check"; for steps already done see `result/handoff-autorun.md`, and do not redo them. The decisions are recorded in Q23–Q25 of `result/grilling-log.md`.

## Quota check (at the start of every round, and after finishing each step or each ticket)

1. Read `C:\Users\User\.claude\usage-latest.json`, which the status-line script `~/.claude/statusline-usage.mjs` writes every 60 seconds. `five_hour_remaining_percentage` is the percentage of the 5-hour quota still left, and `resets_at` is the reset time (Unix seconds).
2. **Stop when ≤ 40% is left (≥ 60% used)**, and follow the "When stopping" section.
3. If the file does not exist, or `updated_at` is more than 10 minutes old, the quota cannot be read, so use the fallback rule: finish at most two big steps this round (steps 1–3 below count as one each; in step 3, every 3 tickets count as one), then stop.
4. Starting a review subagent uses a lot of quota. Check once before starting one; if < 50% is left, do not start it yet and wait for the next round.

## When stopping

1. Stop at a clean point: the ticket in hand is finished or reverted to its original state, `npm run check` passes, and no half-edited files are left.
2. Use `G/productivity/handoff` to update `result/handoff-autorun.md`: what was completed, how far it got, what the next step is, and what questions need the user's decision.
3. Use CronCreate to set the next round (one-off, `recurring: false`): set the time to 6 minutes after `resets_at` (converted to the local time zone; the user asked to wait until 6 minutes after the quota resets before continuing), and write the prompt "[Automatic run, next round] The quota has reset. Read `C:\maven\ilmuHack\result\autorun-plan.md` and `result/handoff-autorun.md`, and continue from where the last round stopped."
4. Report briefly in Chinese: what was done, where it stopped, and what time the next round starts.

## Rules throughout

- First read `C:\maven\ilmuHack\CLAUDE.md` and `C:\maven\ilmuHack\app\CLAUDE.md` in full and follow them (picking skills, the "this step uses" line, the review rules, the delivery notes).
- This time the user said explicitly: once the design images are in `pic/`, **there is no need to wait for his confirmation**; go straight on to the frontend. This is a one-off exception to the habit of "put designs in pic first and wait for confirmation".
- **Do not commit**: ask the user before the first commit. Commit times stay in the history forever, and it would also carry the backend code written by another session.
- When something needs the user's decision (scope, spending money, a change of direction), record it under "Needs the user's decision" in the handoff, skip that item and carry on with other work.

## Steps

### 1. Finishing the interaction design
- The review result is in `result/reviews/2026-11-28-interaction-design.md` (round 1 about 61/100, all four criteria failed). Revise `result/interaction-design.md` according to it.
- The directions the review raised need special handling when fixing:
  - Change the Calibration period to "by number of samples", and calibrate in advance with photos taken before the competition; otherwise option C will never appear during the competition. Or admit outright that the competition version is option A and put C on the roadmap.
  - Fill in the dead ends in the state diagram.
  - "Draw a box around the cracked egg on the camera view" conflicts with using the system camera + model, which give no coordinates: change the demo screen, or change the schema.
  - Grade the workload (must-have / bonus).
  - Design how the judges use the live URL: a Demo Store, sample photos, no real prices visible.
  - Use the terms from GLOSSARY.
- Per CLAUDE.md "Review: the champion standard", start a new review subagent; if it does not pass, keep fixing and reviewing again within the same round, not limited by "2 big steps per round"; stop only after 5 full rounds and with a total above 75.

### 2. Redo the 6 design images (visual direction C, Q24)
- First write `result/DESIGN.md`: RotiPilot's own design spec, in the awesome-design-md format (Stitch DESIGN.md format, 9 sections). Base it on the Uber one and add two functional colours: red only for bad goods and rejections, amber only for items awaiting inspection. See `result/research/awesome-design-md.md`.
- Content: the same flow and demo data as the 6 boards in `result/prototypes/ui-design-bakery/`, but add the interaction details from the fixed `interaction-design.md`, such as Quick Confirm and Spot Check, "go and weigh it first" while waiting, the undo bar, and "Was it sent?".
- Style: follow the `uber` theme in `result/prototypes/ui-design-options/theme.css` and `pic/design-options/option-c-mono.png`. The interface is in English; the explanation column on the left is in Chinese.
- Source files go in `result/prototypes/ui-design-v3/`. First move the current `pic/01-*.png` to `pic/06-*.png` into `pic/v2-dark-lime/` (do not delete them), then render the new images into `pic/`. Look at every image yourself and fix its layout, then review.

### 3. Write the real frontend (Q25)
- Location: `app/`, the same Next.js project as the backend (ADR-0004). The line in `app/CLAUDE.md` saying "do not build UI until it is handed over": this is the user handing it over.
- First read `app/README.md`, `app/src/packages/README.md` and the spec and tickets in `app/.scratch/`. Call backend modules such as `day`; do not change backend modules unless necessary, and record any needed changes in the handoff.
- Process: read `skills/self/agent-environment-design/SKILL.md` in full → `G/engineering/to-spec` to write the frontend spec (based on: the proposal, interaction-design.md, DESIGN.md, the new images in pic/) → `G/engineering/to-tickets`, with tickets in `app/.scratch/frontend/` → `G/engineering/implement`, using `G/engineering/tdd` along the way.
- Libraries: follow the recommendations in `result/research/interaction-tools.md`. The user has allowed installing them; per CLAUDE.md, read the README and key code before installing, and record in the handoff what was installed and how big it is.
- `npm run check` must pass; review the code per the review rules, running the app and walking through it as Staff and as the Owner.

### 4. All done
Report per the "Delivery" section of CLAUDE.md: which skills were used, which files were read, what was changed, the review scores and file paths, what was installed, what is inference, and what needs the user's decision.
