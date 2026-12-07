// Guard (grilling-log Q60): every button or field an ILMU recipe moves the cursor to is really marked on a page,
// and every page a recipe opens exists. A screen change that drops a mark fails here, not in front of the Owner.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RECIPES, recipeMarks } from "./ilmu-recipes";

const SRC = join(import.meta.dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}
const sources = [...files(join(SRC, "app")), ...files(join(SRC, "ui"))].map((path) => readFileSync(path, "utf8"));
const tabbar = readFileSync(join(SRC, "ui", "tabbar.tsx"), "utf8");

describe("ILMU recipes", () => {
  it("connect the shop's data, order for tomorrow and review the quotes", () => {
    expect(Object.keys(RECIPES).sort()).toEqual(["connect_data", "order_tomorrow", "review_quotes"]);
  });

  it("only use marks that are on a page", () => {
    for (const mark of recipeMarks()) {
      if (mark.startsWith("nav:")) {
        expect(tabbar, mark).toContain("data-ilmu={`nav:${tab.href}`}");
        expect(tabbar, mark).toContain(`href: "${mark.slice(4)}"`);
      } else {
        expect(sources.some((s) => [`data-ilmu="${mark}"`, `mark="${mark}"`, `mark: "${mark}"`].some((m) => s.includes(m))), mark).toBe(true);
      }
    }
  });

  it("only open pages that exist", () => {
    for (const recipe of Object.values(RECIPES)) for (const step of recipe.steps) for (const act of step.acts) {
      if (act.do !== "click" || !act.to) continue;
      expect(existsSync(join(SRC, "app", act.to.replace(/^\//, ""), "page.tsx")), act.to).toBe(true);
    }
  });

  it("stop for the Owner where only they can act: the key, the import, price limits, sending to Suppliers and Yes", () => {
    const acts = Object.values(RECIPES).flatMap((r) => r.steps.flatMap((s) => s.acts));
    const clicked = acts.filter((a) => a.do === "click").map((a) => a.mark);
    for (const mark of ["pos.key", "pos.import", "buy.approve-limits", "ready.yes"]) {
      expect(acts.some((a) => a.mark === mark && a.do === "you"), mark).toBe(true);
      expect(clicked, mark).not.toContain(mark);
    }
    expect(acts.filter((a) => a.mark === "buy.get-quotes").map((a) => a.do)).toEqual(["ask"]);
  });
});
