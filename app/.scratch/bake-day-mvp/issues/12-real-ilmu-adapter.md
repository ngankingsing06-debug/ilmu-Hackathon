# 12: Real ILMU vision adapter

**What to build:** when ILMU_API_KEY is set, the vision interface calls the ILMU API (OpenAI-compatible, JSON mode, image as base64 data URI, model configurable, default ilmu-mini-v3.3) with the prompts proven in cv-eval; without a key the mock is used and the app says so.

**Blocked by:** 02

**Status:** done (2026-11-28, npm run check green, mutation-checked)

- [x] No key -> mock adapter, clearly reported
- [x] Request shape matches the ILMU docs (verified against a stub server, no real call in tests)
- [x] Key never logged
