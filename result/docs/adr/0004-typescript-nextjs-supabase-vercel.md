# Tech stack: TypeScript + Next.js PWA + Supabase + Vercel

Frontend and backend both use TypeScript (Next.js, built as a PWA); the database, login and photo storage use Supabase (Postgres), deployed on Vercel. Reasons: the 4 team members' skills are not yet known, so one language keeps things uniform, and the code ILMUcode generates is also more consistent; Vercel is free and directly gives the live URL the competition requires; Supabase's Row Level Security can enforce at the database layer that only the Owner can read Recipes and prices, instead of relying on hiding them in the interface (a requirement of ADR-0003 and Q18). The ILMU API is called only from the server, with the key in an environment variable.

## Considered Options

- A Python FastAPI backend: convenient for data analysis, but means maintaining two languages. Forecasting and bundles are only simple statistics and can be computed in TypeScript or SQL.

2026-12-04: ADR-0009 (an always-on server) was proposed and rejected; the user re-confirmed Vercel + Supabase for the real shop. Nothing is deployed yet: the user has more changes first.

2026-12-04 (spec v7.1): Vercel's free Hobby plan is for personal or non-commercial use (Vercel terms, section 4). The demo project stays on Hobby; the real shop's project, which takes customer payments, goes on Pro (USD 20 a month), pending the user's decision. Migrations run as a deploy step through Supabase's session pooler, never at function start.
