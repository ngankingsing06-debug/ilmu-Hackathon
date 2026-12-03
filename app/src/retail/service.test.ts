import { describe, expect, it, vi } from "vitest";
import { createRetailService } from "./service";
import { matchesLanguage } from "./languages";

const identity = {
  workspace: { id: "shop-1", name: "Corner Store", locale: "en-MY", currency: "MYR", businessDate: "2026-12-01", timeZone: "Asia/Kuala_Lumpur" },
  user: { id: "staff-1", name: "Clerk", role: "Staff" },
  sections: ["inventory", "pos"],
  actions: ["completeSale"],
  csrfToken: "session-test-token",
};

describe("retail API service", () => {
  it("sends the current language when the preference changes", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(identity));
    let locale = "zh-Hans-MY";
    const service = createRetailService(undefined, fetcher, () => locale);
    await service.session();
    fetcher.mockResolvedValueOnce(Response.json(identity));
    locale = "ms-MY";
    await service.session();
    expect(fetcher.mock.calls.map(([, init]) => new Headers(init?.headers).get("accept-language"))).toEqual(["zh-Hans-MY", "ms-MY"]);
  });

  it("matches regional translations without accepting a different Chinese script", () => {
    expect(matchesLanguage("zh-CN", "zh-Hans-MY")).toBe(true);
    expect(matchesLanguage("zh-TW", "zh-Hans-MY")).toBe(false);
    expect(matchesLanguage("ms", "ms-MY")).toBe(true);
    expect(matchesLanguage("", "ms-MY")).toBe(false);
  });

  it("accepts the authenticated workspace and uses only same-origin requests", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(identity));
    const service = createRetailService("/business/retail/v1", fetcher);
    expect(await service.session()).toEqual(identity);
    expect(fetcher).toHaveBeenCalledWith("/business/retail/v1/session", expect.objectContaining({ cache: "no-store", credentials: "same-origin", redirect: "error" }));
    expect(() => createRetailService("//other.example")).toThrow(/same-origin/);
  });

  it("encodes bounded paging and search without building a URL from user input", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ items: [], nextCursor: null, previousCursor: null }));
    const service = createRetailService(undefined, fetcher);
    await service.read("products", { q: "A&B #5", cursor: "next+=/", limit: 25 });
    const [requested] = fetcher.mock.calls[0]!;
    const url = new URL(String(requested), "https://test.example");
    expect(url.pathname).toBe("/api/retail/v1/read/products");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "A&B #5", cursor: "next+=/", limit: "25" });
  });

  it("does not substitute any sample data when authentication or the service fails", async () => {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(Response.json({ error: { code: "AUTH" } }, { status: 401 }));
    fetcher.mockResolvedValueOnce(new Response("<html>Not found</html>", { status: 404 }));
    const service = createRetailService(undefined, fetcher);
    await expect(service.session()).rejects.toMatchObject({ status: 401, code: "AUTH" });
    await expect(service.read("forecast")).rejects.toMatchObject({ status: 404 });
  });

  it("requires valid analysis and preserves an insufficient-data response", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const row = { id: "p1", sku: "P1", productName: "Product", unit: "box", horizonDays: 7, observedUnits: 2 };
    fetcher.mockResolvedValueOnce(Response.json({ items: [{ ...row, result: { status: "insufficient-data", reason: "More transactions are needed." } }], nextCursor: null, previousCursor: null }));
    fetcher.mockResolvedValueOnce(Response.json({ items: [{ ...row, result: { status: "ready", demand: 10, low: 12, high: 13, stockoutOn: null, generatedOn: "2026-12-01", rationale: "Example" } }], nextCursor: null, previousCursor: null }));
    const service = createRetailService(undefined, fetcher);
    expect((await service.read("forecast")).items[0]?.result).toEqual({ status: "insufficient-data", reason: "More transactions are needed." });
    await expect(service.read("forecast")).rejects.toMatchObject({ status: 502, code: "INVALID_RESPONSE" });
  });

  it("requires a durable sale ID and sends CSRF and idempotency headers", async () => {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(Response.json({ ok: true, id: "TX-1" }));
    fetcher.mockResolvedValueOnce(Response.json({ ok: true }));
    const service = createRetailService(undefined, fetcher);
    const payload = { lines: [{ productId: "p1", quantity: 2 }], discount: 0 };
    const request = { csrfToken: "token", key: "once" };
    expect(await service.submit("completeSale", payload, request)).toEqual({ ok: true, id: "TX-1" });
    expect(fetcher.mock.calls[0]).toEqual(["/api/retail/v1/commands/completeSale", expect.objectContaining({
      method: "POST", body: JSON.stringify(payload),
      headers: expect.objectContaining({ "X-CSRF-Token": "token", "Idempotency-Key": "once" }),
    })]);
    await expect(service.submit("completeSale", payload, request)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
});
