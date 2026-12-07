// Guard (code review r2, item 3): every class the trust ladder's Owner screens use (44–47, 53) has a CSS rule.
// Screen 53 once shipped with no CSS at all ("Ordered (Stockvia's reading)RM 6.70", options squashed on one line)
// and the count bar on 44 was never drawn; this fails as soon as a className has no rule anywhere in the Owner's CSS.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "..");
const TRUST_UI = [
  "ui/owner/trust-ladder.tsx",
  "ui/owner/trust-actions.tsx",
  "ui/owner/shift-report.tsx",
  "app/owner/orders/[order]/check/page.tsx",
  "app/owner/suppliers/[supplier]/allow/page.tsx",
];

function cssFiles(dir: string): string[] {
  let out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    // The customer shop's styles never load on the Owner's screens.
    if (statSync(path).isDirectory()) {
      if (relative(SRC, path).replace(/\\/g, "/") !== "app/shop") out = out.concat(cssFiles(path));
    } else if (name.endsWith(".css")) out.push(path);
  }
  return out;
}

/** The text of each `className=` / `formClass=` value: a quoted string or a `{…}` expression with balanced braces. */
function classValues(source: string): string[] {
  const out: string[] = [];
  const re = /\b(?:className|formClass)\s*=\s*/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    let i = m.index + m[0].length;
    if (source[i] === '"') {
      const end = source.indexOf('"', i + 1);
      out.push(source.slice(i, end + 1));
      continue;
    }
    if (source[i] !== "{") continue;
    let depth = 0;
    const start = i;
    for (; i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}" && --depth === 0) break;
    }
    out.push(source.slice(start, i + 1));
  }
  return out;
}

/**
 * Class names in one value: a plain string, the strings a condition chooses between (`? "a" : "b"`, `&& "a"`), and
 * a template literal's fixed parts. A string compared against (`=== "matched"`) is not a class.
 */
export function classesIn(value: string): string[] {
  const words: string[] = [];
  const chosen = (text: string) => {
    for (const m of text.matchAll(/(?:^|[?:({]|&&|\|\|)\s*"([^"]*)"/g)) words.push(...m[1]!.split(/\s+/));
  };
  const rest = value.replace(/`([^`]*)`/g, (_whole, body: string) => {
    words.push(...body.replace(/\$\{[^}]*\}/g, " ").split(/\s+/));
    for (const inner of body.matchAll(/\$\{([^}]*)\}/g)) chosen(inner[1]!);
    return " ";
  });
  chosen(rest);
  return words.filter((w) => /^[a-z][a-z0-9-]*$/.test(w));
}

describe("trust ladder styles", () => {
  it("reads classes from plain, conditional and template classNames", () => {
    expect(classesIn('"card white trust-card"')).toEqual(["card", "white", "trust-card"]);
    expect(classesIn("{`card ${ok ? \"amber\" : \"white\"} trust-check-line`}")).toEqual(["card", "trust-check-line", "amber", "white"]);
    expect(classesIn('{i < shown ? "on" : undefined}')).toEqual(["on"]);
    expect(classesIn('{`card ${l.verdict === "matched" ? "white" : "amber"} trust-card`}')).toEqual(["card", "trust-card", "white", "amber"]);
  });

  it("every class on screens 44–47 and 53 has a CSS rule", () => {
    const css = cssFiles(SRC).map((path) => readFileSync(path, "utf8")).join("\n");
    const missing: string[] = [];
    for (const file of TRUST_UI) {
      const source = readFileSync(join(SRC, file), "utf8");
      const used = new Set(classValues(source).flatMap(classesIn));
      expect(used.size, `${file}: no classes found`).toBeGreaterThan(0);
      for (const name of used) {
        if (!new RegExp(`\\.${name}(?![\\w-])`).test(css)) missing.push(`${file}: .${name}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
