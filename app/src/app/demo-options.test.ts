// The live demo gets the server's environment (review 2026-12-04 r1, B4), so ILMU_API_KEY reaches the
// reply reader; the key stays on the server (src/app/demo-store.ts is server-only).
import { describe, expect, it } from "vitest";
import { demoStoreOptions } from "./demo-options";

describe("the demo store's options", () => {
  it("are the retail shop with the server's env", () => {
    const env = { ILMU_API_KEY: "sk-x" };
    expect(demoStoreOptions(env)).toEqual({ retail: true, env });
  });
});
