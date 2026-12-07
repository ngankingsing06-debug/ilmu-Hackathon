// Review r2 nit: the Owner's bell showed 21–25 unread at once. The bell carries what needs the Owner, one
// line per kind; insights (overstock, slow sellers, bundles) and order status stay on the Actions page.
import { describe, expect, it } from "vitest";
import { bellAlerts, type Alerts } from "../index.js";

const low = (subject: string): Alerts => ({ kind: "low", subject, value: 1, extra: "4", href: "/owner/replenishment" });

describe("the Owner's bell", () => {
  it("keeps one alert of a kind as it is", () => {
    expect(bellAlerts([low("Butter")])).toEqual([low("Butter")]);
  });

  it("folds several of a kind into one line that names them all", () => {
    const folded = bellAlerts([low("Butter"), low("Cake flour"), low("Caster sugar"), { kind: "out", subject: "Cocoa", href: "/owner/replenishment" }]);
    expect(folded).toEqual([
      { kind: "low", subject: "Butter", count: 3, items: ["Butter", "Cake flour", "Caster sugar"], href: "/owner/replenishment" },
      { kind: "out", subject: "Cocoa", href: "/owner/replenishment" },
    ]);
  });

  it("leaves out what needs no step from the Owner now: insights and order status", () => {
    const alerts: Alerts[] = [
      { kind: "overstock", subject: "Tin", value: 90, extra: "2", href: "/x" },
      { kind: "slow", subject: "Jam", value: 0.4, href: "/x" },
      { kind: "bundle", subject: "Jam", related: "Box", value: 0.2, href: "/x" },
      { kind: "order", id: 4, subject: "Supplier B", extra: "2026-12-10", related: "Sent", href: "/owner/orders" },
      { kind: "sync", subject: "Today’s POS export is missing", href: "/owner#pos" },
      { kind: "draft", subject: "Supplier B", extra: "2026-12-10", href: "/owner/buy" },
      { kind: "return", id: 2, subject: "Butter", related: "Supplier B", value: 2, href: "/owner/messages" },
      { kind: "expired", subject: "Cream", value: 3, extra: "2026-12-01", href: "/x" },
      { kind: "expiry", subject: "Milk", value: 3, extra: "2026-12-09", href: "/x" },
    ];
    expect(bellAlerts(alerts).map((a) => a.kind)).toEqual(["sync", "draft", "return", "expired", "expiry"]);
  });

  it("25 alerts of the sample shop come down to at most one per kind", () => {
    const many: Alerts[] = [
      ...Array.from({ length: 12 }, (_, i) => low(`Item ${i}`)),
      ...Array.from({ length: 6 }, (_, i): Alerts => ({ kind: "out", subject: `Gone ${i}`, href: "/owner/replenishment" })),
      ...Array.from({ length: 7 }, (_, i): Alerts => ({ kind: "overstock", subject: `Full ${i}`, value: 90, extra: "2", href: "/x" })),
    ];
    const bell = bellAlerts(many);
    expect(bell.map((a) => [a.kind, a.count])).toEqual([["low", 12], ["out", 6]]);
  });
});
