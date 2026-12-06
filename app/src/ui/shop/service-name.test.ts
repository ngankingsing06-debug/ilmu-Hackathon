// Build review round 1 nit: a courier option names its carrier, not only the service ("J&T Express · Standard").
import { describe, expect, it } from "vitest";
import { serviceName } from "./delivery-options";

const t = (text: string) => text;

describe("a delivery option's name", () => {
  it("names the courier and its service, once", () => {
    expect(serviceName({ kind: "courier", carrier: "J&T Express", service: "Standard" }, t)).toBe("J&T Express · Standard");
    expect(serviceName({ kind: "courier", carrier: "Pos Laju", service: "Pos Laju Next Day" }, t)).toBe("Pos Laju Next Day");
    expect(serviceName({ kind: "courier", carrier: "", service: "Standard" }, t)).toBe("Standard");
    expect(serviceName({ kind: "lalamove", carrier: "Lalamove", service: "CAR" }, t)).toBe("Lalamove car");
  });
});
