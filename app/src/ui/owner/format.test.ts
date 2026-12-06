// Build review round 1 nit: money reads as people write it, with thousands separators, on the Owner's and the
// customer's screens alike.
import { describe, expect, it } from "vitest";
import { rm } from "./format";
import { rm as shopRm } from "../shop/format";

describe("RM amounts", () => {
  it.each([[rm], [shopRm]])("are written with thousands separators and two decimals", (format) => {
    expect(format(1193714.1)).toBe("RM 1,193,714.10");
    expect(format(1195.2)).toBe("RM 1,195.20");
    expect(format(8.9)).toBe("RM 8.90");
    expect(format(0)).toBe("RM 0.00");
  });
});
