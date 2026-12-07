import { describe, expect, it } from "vitest";
import { closestLine, labelCheck, packsPerCase } from "../index.js";

// "Right product?" (2026-12-07): the label the AI read against the line it should be.
describe("the label on a package against the order line", () => {
  it.each([
    ["Manis Jaya Caster sugar 1 kg", "MANIS JAYA Caster Sugar 1KG", "match"],
    ["Manis Jaya Caster sugar 1 kg", "Manis Jaya caster sugar 1000 g", "match"],
    ["Manis Jaya Caster sugar 1 kg", "Manis Jaya Caster Sugar", "match"],
    ["Mak Teh Pineapple jam (weighed) per kg", "Mak Teh Pineapple Jam", "match"],
    ["Susu Sejuk Whipping cream 1 L", "Susu Sejuk Whipping Cream 1L", "match"],
    ["Manis Jaya Caster sugar 1 kg", "Kristal Caster Sugar 1 kg", "wrong"],
    ["Manis Jaya Caster sugar 1 kg", "Manis Jaya Caster Sugar 500g", "wrong"],
    ["Manis Jaya Caster sugar 1 kg", "Manis Jaya Icing Sugar 1 kg", "wrong"],
    ["Manis Jaya Caster sugar 1 kg", "Kakao Mas Cocoa powder", "other"],
    ["Manis Jaya Caster sugar 1 kg", null, "unreadable"],
    ["Bintang Gandum Cake flour 1 kg", "BMINTANG GANDUM Cake Flour 1 kg", "match"],
    // Short words get no slip: "Teh" and "Tea" are different brands.
    ["Mak Teh Lotus paste 500 g tub", "Mak Tea Lotus Paste 500 g", "wrong"],
    ["SMP-Bintang Gandum Cake flour 1 kg", "BINTANG GANDUM Cake Flour Tepung Kek 1 kg", "match"],
    ["Manis Jaya Caster sugar 1 kg", "  ", "unreadable"],
    // A blurred photo: the model copied our own list name, which no real package prints.
    ["SMP-Bintang Gandum Cake flour 1 kg", "SMP-Bintang Gandum Cake flour 1 kg", "unreadable"],
  ] as const)("%s, label %j: %s", (line, label, verdict) => {
    expect(labelCheck(line, label)).toBe(verdict);
  });

  it("finds the line another brand stood in for, and none for an unrelated product", () => {
    const lines = [{ name: "Manis Jaya Caster sugar 1 kg" }, { name: "Mawar Cake flour 1 kg" }];
    expect(closestLine("Kristal Caster Sugar 1 kg", lines)?.name).toBe("Manis Jaya Caster sugar 1 kg");
    expect(closestLine("Kakao Mas Cocoa powder", lines)).toBeUndefined();
  });
});

// Counting from a photo (2026-12-08): a sealed case counts as the packs its label prints.
describe("packs in a case, read off its label", () => {
  it.each([
    ["BINTANG GANDUM PLAIN FLOUR 12 x 1 kg", 12],
    ["Manis Jaya Caster Sugar 24×500g", 24],
    ["BINTANG GANDUM PLAIN FLOUR 1 kg", null],
    ["1 x 25 kg sack", null],
    [null, null],
  ] as const)("%j: %j", (label, packs) => {
    expect(packsPerCase(label)).toBe(packs);
  });
});
