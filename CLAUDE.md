# ilmuHack

Our entry for the ILMU Hackathon (https://hackathon.ilmu.ai/competitions/2): a bakery system for receiving inspection (computer vision), stock, bake planning and purchasing. See `result/proposal.md` (Chinese original: `result/企划书.md`). The user writes in Chinese: reply in Chinese.

- Plans and deliverables go in `result/`. It is the only output folder: whenever a decision changes, update the files in it.
- The system's code is in `app/` (backend); its rules are in `app/CLAUDE.md`.
- `skills/` is a library of skills and tools, read-only. Change no file in any repository cloned there (that breaks `git pull`).

## Loading skills

The skills under `skills/` are not in `.claude/skills/`, so Claude Code does not load them. To use one, **read its SKILL.md in full by path**, then follow it. Read a sibling file that SKILL.md points to only when a step needs it.

- `G` = `skills/general/skills/skills` (mattpocock/skills)
- `I` = `skills/idea/.claude/skills`
- `S` = `skills/self` (skills the user picked and downloaded)

## Required rules

For every task, first pick the matching skill from `G` and `I`. When you start, say "本步使用：<skill>" (this step uses: <skill>); when you deliver, list the skills you used and the files you read. When `~/.claude/skills/` has a skill with the same name (grill-me, grilling, to-tickets, setup-matt-pocock-skills), the version in `G` wins.

**Subagents follow this CLAUDE.md too**: when you start a subagent, the first sentence of its prompt tells it to read `c:\maven\ilmuHack\CLAUDE.md` in full and follow it, including picking skills, "本步使用" and the delivery notes.

**Any code-related task requires reading `S/agent-environment-design/SKILL.md` in full.** Code-related means writing code, reviewing code, fixing bugs, or adding rules to CLAUDE.md or a skill to correct an agent. After reading it, use its inverted pyramid to decide which layer a guardrail belongs in, and list it in "本步使用" together with the skills from the table below. When it hands over to `agent-proof-codebase`, read the local `S/agent-proof-codebase/SKILL.md`.

**When building gates, read `S/agent-proof-codebase/SKILL.md`.** Building gates means building or auditing test and CI gates, including SPEC invariants, mutation testing, fail-to-pass, ratchets and protected judge files. Read its `references/` when you reach the matching step.

| Task | Skill (path) |
|---|---|
| Got the competition or track description | `I/track-decoder` → `result/track-card.md` |
| Generate or extend plans and feature ideas | `I/brainstorm-diverge-converge` (structure) + `I/ideate` (divergence methods and scoring) |
| Rework an existing plan heavily, find a differentiating angle | `I/remix` (starts 15–30 agents and burns about 400–600k tokens: report the cost first, run only after the user replies go) |
| Refine a plan, break down requirements, question the user | `G/productivity/grilling`; with a working directory use `G/engineering/grill-with-docs`, which also writes `GLOSSARY.md` and ADRs |
| Terms, domain model, recording decisions | `G/engineering/domain-modeling` |
| Research and technology choices (APIs, models, open-source libraries) | `G/engineering/research`; for fetching pages see "Going online" below |
| Questions paper cannot settle (CV accuracy, state models, UI) | `G/engineering/prototype`; prototypes go in `result/prototypes/<name>/` |
| Final plan → spec → tasks | `G/engineering/to-spec` → `G/engineering/to-tickets` (before the first use, run `G/engineering/setup-matt-pocock-skills` and choose the local issue tracker) |
| Write code | `G/engineering/implement` (or `implement-spec` for a whole spec), with `G/engineering/tdd` along the way |
| Review code | `G/engineering/code-review` |
| Hard bugs, performance problems | `G/engineering/diagnosing-bugs` |
| Switch sessions, hand over to another agent | `G/productivity/handoff` |
| A questionnaire for others to fill in (the bakery, Suppliers) | `G/productivity/to-questionnaire` |
| Write or change CLAUDE.md or a skill | `G/productivity/writing-for-agents` |
| Not sure which to use | First read `G/engineering/ask-matt/SKILL.md`, the routing map of these skills |

Known gaps: the `tome:*` and `leyline:*` skills and the Python helpers (`select_methods`, `score_idea` and others) that `ideate` refers to are not installed, so its method catalog, rotation and weighted scoring are done by hand. Without an online prior-art check, a novelty score is at most 7. Without the Workflow tool, `remix` uses its inline fallback.

## When making a plan

When the user brings a requirement or asks for a plan, do this together with the skills in the table above:
1. **Reframe the problem**: first find the need the user really wants solved. Check whether a symptom is being treated as the cause, or a means as the goal. If a more worthwhile problem exists, say so directly.
2. **Offer 3 plans**, and for each work through the second- and third-order effects (other modules, user behaviour, system complexity, long-term maintenance cost), drawing on how other fields solve the same kind of problem.
3. **Devil's-advocate review**: assume the recommended plan is wrong, look for counterexamples and edge cases as its strongest opponent would, re-evaluate, and then recommend.

## Other skill libraries (only when the user names them)

- `skills/data/`: follow "Agent Skills (manual invocation)" in `skills/data/README.md`. Suited to data work such as analysing POS sales or demand forecasting; use it only when the user names it.
- `skills/frontend/`: follow `skills/frontend/rendering/README.md`. Its paths `C:/maven/Hackathon_map/rendering/...` correspond to `skills/frontend/rendering/...` here.
- `skills/backend/`: databases, migrations, RLS. Before changing anything about the database in `app/` you **must** read it and follow `skills/backend/README.md`, without waiting for the user to name it.
- `skills/general/CLI-Anything/`: CLI harnesses for desktop software; each program's skill is at `<app>/agent-harness/cli_anything/<app>/skills/SKILL.md`. Use it only when the task has to drive that program.

## Going online

| Need | Tool |
|---|---|
| Search, community discussion (Reddit, X, Xiaohongshu, GitHub search) | `skills/scrap/Agent-Reach/agent_reach/skill/SKILL.md` |
| Fetch static pages, pages that block scrapers | `skills/scrap/Scrapling/agent-skill/Scrapling-Skill/SKILL.md` |
| Crawl many pages into LLM-friendly markdown | `skills/scrap/crawl4ai/` (read its README) |
| Pages rendered by JS, pages that need clicking | `skills/scrap/browser-use/skills/browser-use/SKILL.md`; for a quick job, the local Python playwright 1.60 |

As of 2026-11-28 none of these 4 tools is installed. Before the first use, tell the user what will be installed and how big the download is, and install only after the user agrees. Paid or cloud services (browser-use cloud, x402) need asking every time.

## Third-party tools and models (GitHub and others)

First open the repository and read its README and key code to confirm what it really does, its license, when it was last updated, and what hardware or APIs it needs. Then decide whether to use it, and record the assessment in `result/research/`. Do not run or install code you have not read.

## Review: the champion standard

When a deliverable is finished, and before the user confirms or uses it, first start a **review subagent** to test and score it. Deliverables are code, the designs in `pic/`, and the plans, specs, interaction design, proposal, prototypes and demo material in `result/`. Small changes such as updating a status or adding a line to a log need no review. The bar is **winning the competition**: compare it with a work that could take first place; "good enough to submit" does not pass.

1. **Fresh context, read-only**: no fork. The review subagent changes, creates and deletes no file, and keeps its screenshots in the scratchpad. You write its result to `result/reviews/<YYYY-MM-DD>-<deliverable>.md`, and copy 5–8 key screenshots (the main path and the screens with problems) to `pic/reviews/<YYYY-MM-DD>-<deliverable>-r<round>/`. Do this every round, passed or not.
2. **The brief gives materials only**: its first sentence tells the subagent to read `C:\maven\ilmuHack\CLAUDE.md` in full and follow it (and `app/CLAUDE.md` when reviewing code). The rest says only where the deliverable is, what to compare it with (`result/企划书.md`, `result/track-card.md`, and the relevant designs, specs or ADRs) and the scoring standard, never your own conclusions or self-assessment.
3. **Test by hand**: look at every image; render HTML and look at it; for code, run `npm run check` and `npm run simulate`, then run the app, walk through it as a real user would, and actively look for inputs that break the system; check plans against every hard requirement in `result/track-card.md`. Mark any conclusion not seen first-hand as "unverified".
4. **Score**: out of 100, Working product 40, Real-world usefulness 30, Creativity 20, Demo 10. Give reasons, deductions and evidence for each; this is the model's estimate, not the judges' score. Then list the gaps "a champion entry would have and we do not", sorted by impact, each with a concrete fix and marked important or nit.
5. **Fix, then review again**: after fixing the clear problems, start a new review subagent. It passes only when no important problem is left and every criterion scores above 80% of its maximum. If it does not pass, go straight on fixing and reviewing; do not stop to wait for the user or defer to a later round. Only after 5 full rounds, and with a total above 75, may you stop and tell the user honestly what is still missing. List what needs the user's decision (scope, spending money, a change of direction) and ask. When delivering, give the score, the review file paths, what was fixed, and what was not fixed and why.

## Delivery

Every delivery says which skills were used, which files were read, what was added or changed in `result/`, which content is inference and which has a source, and what was downloaded, installed or paid for.
