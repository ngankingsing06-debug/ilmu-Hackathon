// Review r2 nit: the black bar's "Connect your shop's data" link is the Owner's. Staff (and a customer on the
// shop page) see only "Sample data", with no link to a page they cannot open.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DemoBanner } from "./demo-banner";

const bar = (connect: boolean) =>
  renderToStaticMarkup(createElement(DemoBanner, { reset: async () => undefined, language: null, demo: false, sample: true, connect }));

describe("the sample data label in the real shop", () => {
  it("links the Owner to Connect your shop's data", () => {
    expect(bar(true)).toContain(`href="/owner/setup/connect"`);
  });

  it("shows anyone else the label without the link", () => {
    const html = bar(false);
    expect(html).toContain("Sample data");
    expect(html).not.toContain("/owner/setup/connect");
    expect(html).not.toContain("Connect your shop");
  });
});
