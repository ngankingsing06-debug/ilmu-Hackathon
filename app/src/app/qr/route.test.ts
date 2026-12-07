// The counter QR's fixed address (grilling-log Q59): printed codes hold /qr, and /qr sends the customer on to the
// shop. A temporary redirect, never cached, so where it leads can change without reprinting.
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());

describe("/qr", () => {
  it("sends a scanning customer to the shop, uncached", async () => {
    vi.stubEnv("STOCKVIA_MODE", "shop");
    const res = GET();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/shop");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("does not exist in the demo, which has no shop page", async () => {
    vi.stubEnv("STOCKVIA_MODE", "demo");
    expect(GET().status).toBe(404);
  });
});
