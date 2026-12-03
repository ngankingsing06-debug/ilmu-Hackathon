# Stockvia

Our entry for the [ILMUcode: Jom Bina Hackathon](https://hackathon.ilmu.ai/competitions/2) (team Chill chill).

Stockvia helps independent retailers and small wholesalers use sales and inventory data to evaluate demand, promotions and purchasing. Merchants continue to check out customers in their existing POS. The desktop workspace includes catalog and stock views, forecasting, basket evidence, promotion scenarios, quote comparison and purchase review.

The desktop workspace opens at `/` and uses the [retail API contract](app/docs/retail-api.md). Run in development and open `/sample` to try the original fixture-based flows. The bakery demo remains available at `/legacy` through its existing backend.

## Where things are

| Folder | What is in it |
|---|---|
| [`app/`](app/) | The system: TypeScript packages for the backend (PGlite locally, Postgres/Supabase in production) and the Next.js web app. Start with [`app/README.md`](app/README.md). |
| [`result/`](result/) | The [retail desktop demo](result/retail-desktop.md), archived [bakery proposal](result/proposal.md), domain glossary, design notes, ADRs, prototypes, and reviews. |
| [`pic/`](pic/) | UI designs and the screenshots kept from each review round. |
| [`CLAUDE.md`](CLAUDE.md) | The working rules for the coding agents on this project. |

The review reports in `result/reviews/` are internal working records and stay in Chinese.

## Running it

In `app/`, run `npm ci` and `npm run dev`, then open `http://localhost:3000/`. Use `npm run check` for type checking, module boundaries, and tests.

## Skill libraries (not in this repository)

The agents working on this project load skills from a local `skills/` folder that is not committed. It holds clones of these open-source repositories, each under its own license:

- [mattpocock/skills](https://github.com/mattpocock/skills)
- [Panniantong/Agent-Reach](https://github.com/Panniantong/Agent-Reach)
- [D4Vinci/Scrapling](https://github.com/D4Vinci/Scrapling)
- [browser-use/browser-use](https://github.com/browser-use/browser-use)
- [unclecode/crawl4ai](https://github.com/unclecode/crawl4ai)

It also holds skills the team collected or wrote locally (`skills/self`, `skills/idea`, `skills/data`, `skills/frontend`, `skills/backend`, `skills/general/CLI-Anything`).

Third-party software the app itself uses is credited in [`app/README.md`](app/README.md#credits).
