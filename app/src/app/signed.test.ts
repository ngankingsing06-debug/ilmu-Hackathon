import { describe, expect, it } from "vitest";
import { sign, unsign } from "./signed";

describe("signed cookies (r5 I-E)", () => {
  it("reads back what it signed, and nothing typed by hand", () => {
    expect(unsign(sign("owner"))).toBe("owner");
    expect(unsign("owner")).toBeNull();
    expect(unsign("owner.AAAA")).toBeNull();
    expect(unsign(sign("staff").replace("staff", "owner"))).toBeNull();
    expect(unsign(undefined)).toBeNull();
  });
});
