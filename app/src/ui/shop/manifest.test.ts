// "Add to home screen" for customers (grilling-log Q55, review 2026-12-07 r1): the installed app opens the shop's
// own page, stays inside it, and carries the shop's name, never the Owner's Stockvia sign-in.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CUSTOMER_PAPER, shopManifest } from "./manifest";

describe("the customer app's install manifest", () => {
  it("opens and stays in the shop under the shop's name", () => {
    const m = shopManifest("Kedai Bakeri Ceria");
    expect(m.start_url).toBe("/shop");
    expect(m.scope).toBe("/shop");
    expect(m.id).toBe("/shop");
    expect(m.name).toBe("Kedai Bakeri Ceria");
    expect(m.display).toBe("standalone");
  });

  it("uses the customer app's black and white, not the Owner's navy", () => {
    const m = shopManifest("Ceria");
    const hex = /--cust-paper:\s*#([0-9a-f]{6})/i.exec(readFileSync(join(import.meta.dirname, "..", "..", "app", "tokens.css"), "utf8"))![1]!;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    expect(CUSTOMER_PAPER).toBe(`rgb(${r}, ${g}, ${b})`);
    expect(m.theme_color).toBe(CUSTOMER_PAPER);
    expect(m.background_color).toBe(CUSTOMER_PAPER);
  });

  it("keeps a long name short on the home screen", () => {
    expect(shopManifest("Kedai Bakeri Ceria Sentosa").short_name.length).toBeLessThanOrEqual(12);
  });
});
