# Evaluation: agent-environment-design skill

- Source: https://github.com/Aloysius8895/Personalskills/tree/main/skills/agent-environment-design
- Local location: `skills/self/agent-environment-design/` (`SKILL.md` 14.6 KB, `sources.md` 0.7 KB)
- Downloaded: 2026-11-28, commit `e1ef62c911420671e7a80adf5fea0ec8f7393f0e` (2026-11-28 13:09 UTC)
- License: the repository has no LICENSE file, and the GitHub API shows `license: null`. The repository was created on 2026-11-18 and has 0 stars.
- Dependencies: none. Markdown only; no scripts, no installation steps, no API calls.
- Source of the content: Lauren Tan's talk *All Code Is Slop (Except Mine)* (https://www.youtube.com/watch?v=O_zcc6Xl12g ). The skill itself notes that it relies only on the English auto-generated captions and was not checked against the video footage.
- The repository's CHANGELOG says: on 2026-11-20 it was tested once on a small Electron-style JS project (lint blocked a timer patch, a cross-boundary import and a justifying comment). This is the author's own account; I did not reproduce it.

## What it does

When an AI coding agent keeps making the same mistake, it helps you decide which layer the guardrail belongs in. The priority is an "inverted pyramid":
1. The code itself (API, architecture, directory boundaries), so the wrong pattern cannot be written
2. Machine checks (lint, types, tests)
3. Runtime or formal verification (let the agent run the program itself, feature maps, screenshots and recordings)
4. Prose comes last (CLAUDE.md, rules, skills)

It also covers: a 6-step decision process for corrections; "the codebase is the agent's biggest input" (bad patterns get copied, so you must both block new ones and clean up old ones); lint error messages should point to the root cause; checking the inner loop before building a "software factory" that opens PRs or merges automatically; and a repository audit checklist.

For the actual work of building CI gates, mutation testing, ratchets and the like, it hands off to another skill, `agent-proof-codebase` (https://github.com/cassandre60/skills ), which was not downloaded.

## Relevance to this project

Suited to the coding stage (`G/engineering/implement`, `tdd`, `code-review`) and to times when CLAUDE.md is being changed. In tasks that involve no code, such as proposals, research and questionnaires, most of its content does not apply.

**Decision (2026-11-28, confirmed by the user)**: CLAUDE.md requires reading this skill in full for coding-related tasks, which covers writing code, reviewing code, fixing bugs, and adding rules to CLAUDE.md or skills to correct an agent. Other tasks do not read it.
