# Evaluation: agent-proof-codebase skill

- Source: https://github.com/cassandre60/skills/tree/main/skills/agent-proof-codebase
- Local location: `skills/self/agent-proof-codebase/` (38 files, about 148 KB)
- Downloaded: 2026-11-28, commit `95d735c7ecc5f71378ac29db9bacc9ce903cc428` (2026-11-19). The repository was last pushed on 2026-11-20.
- License: MIT (there is a LICENSE file in the skill folder, and the GitHub API also shows MIT). The repository was created on 2026-10-05 and has 1 star.
- Dependencies: the Python 3 standard library and git; `fail_to_pass_check.sh` also needs bash. No external API calls and no installation steps.
- Origin: `skills/self/agent-environment-design` hands the work of building gates off to this skill.

## What it does

It turns the "merge" step into a check that cannot be faked, so that every accepted change has machine-verified evidence, whether the change comes from a human, a weak agent or a strong agent. Its core question is: "What is the cheapest path to passing without being correct? Have I blocked it?"

- **5 modes**: A build or retrofit gates, B audit the strength of existing tests and CI, C work in a repository that already has gates, D performance optimisation, E red-team the gates themselves.
- **7 rules of conduct**:
  1. Do not say "fixed" for a result you have not seen with your own eyes
  2. Do not change referee files (SPEC, CI, baselines, etc.) to get a pass
  3. Do not weaken checks
  4. Change the code, not the tests
  5. Do not grade yourself
  6. Only ask the user about things that truly need the user's decision
  7. Say which things you chose not to do
- **The 14 steps of Workflow A**: measure the baseline, delete code first, risk tiers (R0–R3), write `SPEC.md` invariants, testable architectural seams, property/model/differential/crash-consistency tests, mutation testing, evidence contracts, ratchets and budgets, protect referee files, CI tiers (T0–T4), red-team corpus, `CONTRIBUTING.md`.
- **references/**: 13 in-depth documents, read when you reach the matching step.
- **assets/**: 11 templates (SPEC, GATES, gates.sh, GitHub Actions, CODEOWNERS, PR template, AGENTS snippet, etc.).

## Script review (9 scripts plus 1 test file, all read, none run)

| Script | What it does | Side effects |
|---|---|---|
| `assess_repo.py` | Estimates maturity L0–L5 from file names and grep results only | Read-only |
| `banned_apis_check.py` | Checks specified directories for banned APIs according to JSON rules | Read-only |
| `protected_paths_check.py` | Checks whether the git diff touches protected paths | Read-only |
| `test_weakening_check.py` | Checks the git diff for deleted assertions, added skips and added suppressions | Read-only |
| `spec_trace_check.py` | Checks that every INV-xxx in the SPEC is referenced by a test | Read-only |
| `ratchet_check.py` | Compares current metrics with the baseline; only improvements are allowed | Rewrites the baseline file when `--update` is passed |
| `fail_to_pass_check.sh` | Proves, in a temporary git worktree, that a test fails on the old code and passes on the new code | Creates a temporary worktree and cleans it up on exit; runs the test command the user provides |
| `manual_mutation_runner.py` | Modifies source files according to a hand-written list of mutations, runs the tests, then restores them | Temporarily modifies files in the working tree (restored in a finally block); by default refuses to run if the files have uncommitted changes |
| `redteam_runner.py` | Applies bad patches in a temporary worktree and checks whether the gates block them | Creates a temporary worktree; runs the gate command the user provides |

None of the scripts contain code for network access, downloading, uploading or reading credentials. The three scripts that run commands only run the test or gate commands passed in by the caller. The references and assets were checked with grep: no installation commands, no external URLs, and no prompt-injection-style instructions. For the 13 references I only looked at the heading structure and did not read them line by line.

## Relevance to this project (inference)

- This skill is on the heavy side, suited to repositories with a fair amount of code that are going onto CI. At the hackathon prototype stage we will probably only use part of it: the rules of conduct, fail-to-pass for bugfixes, and SPEC invariants and property tests for the core calculations (stock deduction, Bake Plan).
- The scripts call `python3`. On this Windows machine that may need to become `python`, and they only work inside a git repository. The project is not a git repository yet.
**Decision (2026-11-28, confirmed by the user)**: a pointer was added to CLAUDE.md; read it only when building gates. Building gates means building or auditing test and CI gates. When `agent-environment-design` hands off to this skill, it also points to this local copy.
