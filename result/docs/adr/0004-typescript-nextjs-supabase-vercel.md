# Tech stack: TypeScript + Next.js PWA + Supabase + Vercel

Frontend and backend both use TypeScript (Next.js, built as a PWA); the database, login and photo storage use Supabase (Postgres), deployed on Vercel. Reasons: the 4 team members' skills are not yet known, so one language keeps things uniform, and the code ILMUcode generates is also more consistent; Vercel is free and directly gives the live URL the competition requires; Supabase's Row Level Security can enforce at the database layer that only the Owner can read Recipes and prices, instead of relying on hiding them in the interface (a requirement of ADR-0003 and Q18). The ILMU API is called only from the server, with the key in an environment variable.

## Considered Options

- A Python FastAPI backend: convenient for data analysis, but means maintaining two languages. Forecasting and bundles are only simple statistics and can be computed in TypeScript or SQL.
