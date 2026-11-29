import { defineConfig } from "vitest/config";

// Run tests with `npm test` (scripts/vitest.mjs), not `npx vitest`: the launcher fixes the
// Windows lower-case drive letter problem before Vitest starts.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    // The first database test in each file also starts Postgres (PGlite) and migrates the template
    // it clones from: about 1–2 s alone, over 5 s when 20+ files start in parallel. That start-up
    // is real work, not a logic flake; every test after it runs in well under a second.
    testTimeout: 30_000,
    // beforeEach opens a database too, so hooks get the same allowance (review round 3, I6).
    hookTimeout: 30_000,
    // Each worker starts its own PGlite (WASM Postgres). With one worker per core (15 on a 16-core
    // machine) and Docker's VM running, workers crashed natively (0xC0000409, "PGlite failed to
    // initialize") although no test logic changed; at 4 workers every run passed. 6 keeps it fast.
    maxWorkers: 6,
  },
});
