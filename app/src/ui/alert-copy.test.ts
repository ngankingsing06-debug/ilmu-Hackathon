// The bell's folded line (review r2 nit): "Low stock · 12 items", the first names, all of them as evidence; and
// it counts as new again only when what it names changes.
import { describe, expect, it } from "vitest";
import type { Alerts } from "../packages/screens/index";
import { alertCopy, alertKey } from "./alert-copy";

const folded = (items: string[]): Alerts => ({ kind: "low", subject: items[0]!, count: items.length, items, href: "/owner/replenishment" });

describe("a folded bell line", () => {
  it("says how many, names the first three and lists them all in the evidence", () => {
    const copy = alertCopy(folded(["Butter", "Cake flour", "Caster sugar", "Cocoa", "Yeast"]), "en");
    expect(copy).toMatchObject({ label: "Low stock", title: "5 items", summary: "Butter, Cake flour, Caster sugar +2 more", detail: "Butter, Cake flour, Caster sugar, Cocoa, Yeast" });
    expect(alertCopy(folded(["Butter", "Cocoa"]), "en").summary).toBe("Butter, Cocoa");
    expect(alertCopy(folded(["SMP-A", "SMP-B", "SMP-C", "SMP-D"]), "zh")).toMatchObject({ title: "4 件商品", summary: "SMP-A, SMP-B, SMP-C 另有 1 项" });
  });

  it("is the same line while it names the same items, in any order, and a new one when they change", () => {
    expect(alertKey(folded(["Butter", "Cocoa"]))).toBe(alertKey(folded(["Cocoa", "Butter"])));
    expect(alertKey(folded(["Butter", "Cocoa"]))).not.toBe(alertKey(folded(["Butter", "Cocoa", "Yeast"])));
    expect(alertKey(folded(["Butter", "Cocoa"]))).not.toBe(alertKey({ kind: "low", subject: "Butter", value: 1, extra: "4", href: "/owner/replenishment" }));
  });
});
