import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sign, unsign } from "./signed";

// Cookies are always signed with COOKIE_SECRET, which must be set (mode.ts checkShopSecrets).
beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
});
afterEach(() => vi.unstubAllEnvs());

describe("signed cookies (r5 I-E)", () => {
  it("reads back what it signed, and nothing typed by hand", () => {
    expect(unsign(sign("owner"))).toBe("owner");
    expect(unsign("owner")).toBeNull();
    expect(unsign("owner.AAAA")).toBeNull();
    expect(unsign(sign("staff").replace("staff", "owner"))).toBeNull();
    expect(unsign(undefined)).toBeNull();
  });
});
