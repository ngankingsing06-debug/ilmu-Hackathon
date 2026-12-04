# Run on one always-on server as two processes (demo and shop), not on Vercel functions (amends ADR-0004)

Status: rejected 2026-12-04. The user chose option C, Vercel functions plus Supabase (ADR-0004 stands). Kept for the record of why the server was considered; the demo-sandbox risk below still applies to option C.

Stockvia runs as two Node processes (`next start`) on one always-on server in Singapore behind one HTTPS reverse proxy:

- the **demo** process serves judges and visitors from per-visitor in-memory sandboxes;
- the **shop** process serves the real shop from a durable database.

The demo keeps each visitor's whole PGlite database in process memory (about 270 MB, up to 3) and rebuilds it from an in-process journal. On serverless functions a later request can land on a new instance, so the visitor's sandbox would be gone. Two processes also mean a demo that runs out of memory cannot take the real shop down.

The shop's database is PGlite on the server's disk for this week: no second account, no network hop, and the same SQL migrations and ADR-0006 roles. A daily encrypted backup is copied off the server. Moving to managed Postgres (Supabase, through its connection pooler in the same region) later is the existing `pg` adapter plus a restore.

## Considered options

- **Vercel functions plus Supabase (ADR-0004)**: free and simplest to deploy. But the demo would need its journal moved into a database, Supabase's direct connection is IPv6-only (the pooler is needed), and Vercel's Hobby plan is for non-commercial use [unverified]. Kept as the target for after the competition if the shop continues.
- **A team member's computer behind a free tunnel**: free, but the URL must stay up until 14 Dec, and a home computer and connection are a single point of failure.
- **One process for both**: simpler, but one demo memory spike stops the shop.

## Consequences

- An always-on server costs money unless a free tier is available. The size: 2 vCPU, at least 4 GB RAM, Node 22.
- Operations become ours: an uptime monitor, a daily-job heartbeat and error alerts to a team phone.
- Each process gets its own signing key, so a demo cookie can never be accepted by the shop.
- For this week this supersedes grilling-log Q30 (Supabase + Vercel free tiers). Q30 applies again if the shop moves to managed Postgres after the competition.
