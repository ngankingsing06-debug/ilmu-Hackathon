# Stockvia

Stockvia adapts the original RotiPilot application for baking ingredient retailers and wholesalers. The current website runs a local retail demo with manual receiving, stock tracking, POS CSV import, sales analysis, replenishment and purchasing. Start with the [final delivery report](result/stockvia-final-delivery-report.md) for setup, verification and environment limits.

## Original RotiPilot project

Our entry for the [ILMUcode: Jom Bina Hackathon](https://hackathon.ilmu.ai/competitions/2) (team Chill chill).

RotiPilot helps a small bakery run its three daily decisions with evidence instead of memory:

- **Receiving**: Staff photograph the supplier's invoice, the goods and the expiry labels. The ILMU vision model reads them, flags bad goods, and only the accepted quantity enters stock. Rejected goods become a return claim with the photo.
- **Baking**: the Bake Plan for tomorrow comes from POS sales, corrected for days that sold out early, with a reason for every number.
- **Buying**: purchase suggestions per supplier, and order, price and return messages that the AI agent prepares and the Owner sends from WhatsApp. Nothing is sent or paid by the system.

## Where things are

| Folder | What is in it |
|---|---|
| [`app/`](app/) | The system: TypeScript packages for the backend (PGlite locally, Postgres/Supabase in production) and the Next.js web app. Start with [`app/README.md`](app/README.md). |
| [`result/`](result/) | The plan and its decisions: the proposal ([English](result/proposal.md), [Chinese](result/企划书.md)), [`GLOSSARY.md`](result/GLOSSARY.md), [`grilling-log.md`](result/grilling-log.md), [`interaction-design.md`](result/interaction-design.md), [`DESIGN.md`](result/DESIGN.md), the ADRs in [`docs/adr/`](result/docs/adr/), research notes, CV evaluation material and review reports. |
| [`pic/`](pic/) | UI designs and the screenshots kept from each review round. |
| [`CLAUDE.md`](CLAUDE.md) | The working rules for the coding agents on this project. |

The review reports in `result/reviews/` are original team records and stay in Chinese. References in these records to retired HTML prototypes or completed scratch tickets describe the original project. Those files are available in the local recovery archive listed in the [final cleanup report](result/stockvia-final-cleanup-report.md).

## Running it

See [`app/README.md`](app/README.md). In short, inside `app/`: use Node 22 or newer, then run `npm ci` and `npm run dev`. Use `npm run check` for code and tests. `npm run simulate` runs the original bakery simulation.

## Skill libraries (not in this repository)

The agents working on this project load skills from a local `skills/` folder that is not committed. It holds clones of these open-source repositories, each under its own license:

- [mattpocock/skills](https://github.com/mattpocock/skills)
- [Panniantong/Agent-Reach](https://github.com/Panniantong/Agent-Reach)
- [D4Vinci/Scrapling](https://github.com/D4Vinci/Scrapling)
- [browser-use/browser-use](https://github.com/browser-use/browser-use)
- [unclecode/crawl4ai](https://github.com/unclecode/crawl4ai)

It also holds skills the team collected or wrote locally (`skills/self`, `skills/idea`, `skills/data`, `skills/frontend`, `skills/backend`, `skills/general/CLI-Anything`).

Third-party software the app itself uses is credited in [`app/README.md`](app/README.md#credits).
