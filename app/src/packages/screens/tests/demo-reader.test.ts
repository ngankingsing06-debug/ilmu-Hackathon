// The live demo reads Supplier replies with ILMU when the server has ILMU_API_KEY (review 2026-12-04
// r1, B4): the sample reader is only the fallback, and the badge names the reader actually used.
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDemoStore } from "../demo-store.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("which reader the demo uses", () => {
  it("ILMU with the model from the env when ILMU_API_KEY is set (fake fetch, no real call)", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const content = JSON.stringify({
        unitPrice: { value: 17.25, evidence: "RM17.25 ok" },
        arrivesOn: { value: "2026-12-01", evidence: "Can send Tuesday" },
      });
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    }) as unknown as typeof fetch);
    const store = await openDemoStore({ retail: true, env: { ILMU_API_KEY: "sk-demo-key", ILMU_TEXT_MODEL: "ilmu-test-model" } });
    try {
      await store.owner().importSamplePos();
      const p = store.owner().purchasing;
      const c = (await p.compare()).items.find((i) => i.room)!;
      const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
      await p.markCounterSent(id);
      const n = await p.negotiation(id);
      expect(n.reader).toEqual({ using: "ilmu", model: "ilmu-test-model" });
      expect(n.sampleReplies).toEqual([]);
      const read = await p.readReply(id, { text: "Boss RM17.25 ok. Can send Tuesday." });
      expect(read).toMatchObject({ ok: true, reader: { using: "ilmu" }, reading: { unitPrice: 17.25, arrivesOn: "2026-12-01" } });
      expect(calls).toHaveLength(1);
      expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer sk-demo-key");
    } finally {
      await store.close();
    }
  });

  it("the sample reader without a key", async () => {
    const store = await openDemoStore({ retail: true, env: {} });
    try {
      await store.owner().importSamplePos();
      const p = store.owner().purchasing;
      const c = (await p.compare()).items.find((i) => i.room)!;
      const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
      expect((await p.negotiation(id)).reader).toEqual({ using: "sample", model: null });
    } finally {
      await store.close();
    }
  });
});
