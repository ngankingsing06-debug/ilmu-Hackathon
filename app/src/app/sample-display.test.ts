// The sample shop's names on screen (user 2026-12-07): every sample name starts with SMP- in the database,
// which is how the switch to the shop's own data finds them, but the screens show them without it.
import { describe, expect, it } from "vitest";
import { sampleDisplay, withoutSamplePrefix } from "./sample-display";

const NAMES = ["SMP-Lembu Emas Unsalted butter 250 g", "SMP-Sejuk Dairy Supplies", "SMP-Glaze"];

describe("sampleDisplay", () => {
  const d = sampleDisplay(NAMES);

  it("shows a sample name without SMP-, alone or inside a sentence", () => {
    expect(d.shown("SMP-Lembu Emas Unsalted butter 250 g")).toBe("Lembu Emas Unsalted butter 250 g");
    expect(d.shown("SMP-Glaze")).toBe("Glaze");
    expect(d.shown("Order 20 SMP-Lembu Emas Unsalted butter 250 g from SMP-Sejuk Dairy Supplies"))
      .toBe("Order 20 Lembu Emas Unsalted butter 250 g from Sejuk Dairy Supplies");
  });

  it("shows other sample words in text without SMP- (the shop's sample name, address, codes in a chat)", () => {
    expect(d.shown("SMP-Bakeware Corner")).toBe("Bakeware Corner");
    expect(d.shown("SMP-0018 gula kastor RM66/bal")).toBe("0018 gula kastor RM66/bal");
  });

  it("leaves a word without spaces alone unless it is a sample name: tokens, links and ids keep their bytes", () => {
    expect(d.shown("SMP-abc123_xyz")).toBe("SMP-abc123_xyz");
    expect(d.shown("https://shop.example/order#SMP-tok")).toBe("https://shop.example/order#SMP-tok");
    expect(d.shown("SMP-SAMPLE")).toBe("SMP-SAMPLE");
  });

  it("shows a WhatsApp link's prepared message without SMP-, and keeps the number and the rest of the link", () => {
    expect(d.shown("https://wa.me/60100000105?text=Hello%20SMP-Alat%20Bakeri%20Global%2C%0A%0A-%20SMP-Dapur%20Ayu"))
      .toBe("https://wa.me/60100000105?text=Hello%20Alat%20Bakeri%20Global%2C%0A%0A-%20Dapur%20Ayu");
    expect(d.shown("https://wa.me/?text=SMP-Glaze")).toBe("https://wa.me/?text=Glaze");
    expect(d.shown("https://t.me/bot?start=SMP-x%20SMP-y")).toBe("https://t.me/bot?start=SMP-x%20SMP-y");
  });

  it("gives the database's name back for a name the screens showed, and leaves every other text alone", () => {
    expect(d.real("Lembu Emas Unsalted butter 250 g")).toBe("SMP-Lembu Emas Unsalted butter 250 g");
    expect(d.real("Glaze")).toBe("SMP-Glaze");
    expect(d.real("en")).toBe("en");
    expect(d.real("SMP-Glaze")).toBe("SMP-Glaze");
  });

  it("does nothing for the shop's own data", () => {
    const own = sampleDisplay([]);
    expect(own.shown("Tepung 1kg")).toBe("Tepung 1kg");
    expect(own.real("Glaze")).toBe("Glaze");
  });
});

describe("withoutSamplePrefix", () => {
  const display = () => sampleDisplay(NAMES);

  it("strips results deep (arrays, objects, Maps), sync and async, and keeps Dates and class instances", async () => {
    const when = new Date("2026-12-07T09:00:00+08:00");
    const bytes = new Uint8Array([1, 2]);
    const store = withoutSamplePrefix({
      owner: () => ({
        today: async () => ({ lines: [{ product: "SMP-Glaze", at: when, bytes }], byItem: new Map([["SMP-Glaze", ["SMP-Sejuk Dairy Supplies"]]]) }),
        title: "SMP-Lembu Emas Unsalted butter 250 g",
      }),
    }, display);
    const owner = store.owner();
    expect(owner.title).toBe("Lembu Emas Unsalted butter 250 g");
    const today = await owner.today();
    expect(today.lines[0]).toEqual({ product: "Glaze", at: when, bytes });
    expect(today.lines[0]!.at).toBe(when);
    expect(today.lines[0]!.bytes).toBe(bytes);
    expect([...today.byItem]).toEqual([["Glaze", ["Sejuk Dairy Supplies"]]]);
  });

  it("strips a record's keys when they are names (on hand by item), and gives them back on the way in", async () => {
    const seen: unknown[] = [];
    const store = withoutSamplePrefix({
      owner: () => ({
        onHand: async () => ({ "SMP-Glaze": 2, "SMP-Lembu Emas Unsalted butter 250 g": 40 }),
        setCounts: async (counts: Record<string, number>) => void seen.push(counts),
      }),
    }, display);
    expect(await store.owner().onHand()).toEqual({ Glaze: 2, "Lembu Emas Unsalted butter 250 g": 40 });
    await store.owner().setCounts({ Glaze: 3 });
    expect(seen).toEqual([{ "SMP-Glaze": 3 }]);
  });

  it("gives every method the database's names back, deep in its arguments (a link, a form)", async () => {
    const seen: unknown[] = [];
    const store = withoutSamplePrefix({
      owner: () => ({
        sellOut: async (product: string, day: string) => (seen.push(product, day), { product }),
        addItem: async (op: { ingredient: string; quantity: number }) => (seen.push(op), op),
      }),
    }, display);
    expect(await store.owner().sellOut("Glaze", "2026-12-07")).toEqual({ product: "Glaze" });
    await store.owner().addItem({ ingredient: "Glaze", quantity: 2 });
    expect(seen).toEqual(["SMP-Glaze", "2026-12-07", { ingredient: "SMP-Glaze", quantity: 2 }]);
  });

  it("calls a method on its own object, so its own calls see the database's names", async () => {
    const owner = {
      name: () => "SMP-Glaze",
      async check() {
        return this.name() === "SMP-Glaze";
      },
    };
    expect(await withoutSamplePrefix({ owner: () => owner }, display).owner().check()).toBe(true);
  });

  it("passes the parts it is told to leave alone straight through", async () => {
    const auth = { token: () => "SMP-a b" };
    const store = withoutSamplePrefix({ auth, owner: () => ({ x: "SMP-a b" }) }, display, ["auth"]);
    expect(store.auth).toBe(auth);
    expect(store.auth.token()).toBe("SMP-a b");
    expect(store.owner().x).toBe("a b");
  });

  it("reads the names at each call, so a switch to the shop's own data shows at once", () => {
    let names = NAMES;
    const store = withoutSamplePrefix({ owner: () => ({ name: "SMP-Glaze x" }) }, () => sampleDisplay(names));
    expect(store.owner().name).toBe("Glaze x");
    names = [];
    expect(withoutSamplePrefix({ owner: () => ({ name: "Glaze" }) }, () => sampleDisplay(names)).owner().name).toBe("Glaze");
  });
});
