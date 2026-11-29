# Evaluation: supabase-postgres-best-practices skill

- Source: https://github.com/supabase/agent-skills/tree/main/skills/supabase-postgres-best-practices
- Local location: `skills/backend/database/supabase-agent-skills/skills/supabase-postgres-best-practices/` (SKILL.md plus 34 references)
- Downloaded: 2026-11-28, using sparse checkout, commit `c9be0e9` (2026-10-02). The repository was last pushed on 2026-11-12.
- License: MIT (GitHub API). Maintained officially by Supabase, 3,150★.
- Dependencies: none. Markdown only; no scripts, no API calls.

## What was read
SKILL.md, plus these 6 rules: `security-rls-basics`, `security-privileges`, `schema-primary-keys`, `schema-data-types`, `schema-foreign-key-indexes`, `schema-constraints`.

## Usefulness for this project
- **Only the Owner can see Recipes (Q18, ADR-0004)**: use RLS `enable` plus `force row level security` to enforce this at the database layer, instead of relying on filtering in the application. The application connects with an ordinary role, not a superuser, because a superuser bypasses RLS.
- Table rules: IDs use `bigint generated always as identity`, money uses `numeric`, times use `timestamptz`, enums use `text` plus a check; every foreign key column gets an index; migrations must not use `add constraint if not exists` (Postgres does not support this syntax).

## Decision
Adopted, filed under `skills/backend/database/`, with usage written in `skills/backend/README.md`.
