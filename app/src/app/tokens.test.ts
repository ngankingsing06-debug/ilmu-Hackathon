// Guard: DESIGN.md tokens are the only colours in UI code. A hex colour anywhere else in
// src/app or src/ui fails here, so screens cannot drift from the design (or bring back green).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const TOKEN_FILE = join(ROOT, "app", "tokens.css");
const UI_DIRS = [join(ROOT, "app"), join(ROOT, "ui")];
const HEX = /#[0-9a-fA-F]{3,8}\b/g;

function files(dir: string): string[] {
  let out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out = out.concat(files(path));
    else if (/\.(tsx?|css)$/.test(name) && !name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

export function hexOutsideTokens(paths: string[]): string[] {
  const found: string[] = [];
  for (const path of paths) {
    if (path === TOKEN_FILE) continue;
    for (const m of readFileSync(path, "utf8").matchAll(HEX)) found.push(`${relative(ROOT, path)}: ${m[0]}`);
  }
  return found;
}

describe("design tokens", () => {
  it("UI code uses DESIGN.md tokens, never raw hex colours", () => {
    expect(
      hexOutsideTokens(UI_DIRS.flatMap(files)),
      "Use a var(--token) from src/app/tokens.css (DESIGN.md §2). If the colour is truly new, add it to DESIGN.md and tokens.css first.",
    ).toEqual([]);
  });

  it("the legacy palette defines the two functional colours and no green", () => {
    const css = readFileSync(TOKEN_FILE, "utf8").split(".rp {")[0] ?? "";
    expect(css).toContain("--red-ink: #B42318");
    expect(css).toContain("--amber: #B54708");
    expect(css).not.toMatch(/--green/);
  });

  it("scopes the retail palette to the retail workspace", () => {
    const css = readFileSync(TOKEN_FILE, "utf8");
    expect(css).toMatch(/\.rp\s*\{[^}]*--rp-accent:/s);
    expect(css.split(".rp {")[0]).not.toContain("--rp-accent:");
  });
});
