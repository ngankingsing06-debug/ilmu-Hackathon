// 2026-12-08 (user): the top bar carries no "Demo" / "Starter data" label, for the Owner or anyone else.
// (Before: a chip, linked to Connect your shop's data for the Owner; that page is still under Settings.)
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopBar } from "./top-bar";

const bar = (connect: boolean) =>
  renderToStaticMarkup(createElement(TopBar, { language: null, sample: true, connect }));

describe("the top bar on the sample shop", () => {
  it.each([true, false])("shows no demo or sample label (Owner: %s)", (connect) => {
    const html = bar(connect);
    expect(html).not.toMatch(/demo-chip|Sample data|>Demo</);
    expect(html).not.toContain("/owner/setup/connect");
  });
});
