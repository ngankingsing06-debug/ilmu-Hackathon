/**
 * JSON that keeps every key of an object in order, repeats included. `ilmu-mini-v3.3` answered
 * `{"unitPrice": 46.2, "evidence": "…", "quantity": 12, "evidence": "…"}` (2026-12-06 live run, 55 of 59 answers):
 * `JSON.parse` keeps only the last "evidence", so the words that belong to each value would be lost.
 */
export type Json = null | boolean | number | string | Json[] | Entries;
/** An object as its key/value pairs, in the order written. */
export interface Entries { entries: [string, Json][] }

export const isEntries = (v: Json | undefined): v is Entries => typeof v === "object" && v !== null && !Array.isArray(v);

/** The parsed value, or null when `text` is not JSON (a code fence around it is allowed). */
export function parseOrdered(text: string): { value: Json } | null {
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let i = 0;
  const fail = (): never => { throw new SyntaxError("not JSON"); };
  const space = () => { while (i < body.length && /\s/.test(body[i]!)) i++; };
  const value = (): Json => {
    space();
    const c = body[i];
    if (c === "{") {
      i++;
      const entries: [string, Json][] = [];
      space();
      if (body[i] === "}") { i++; return { entries }; }
      for (;;) {
        space();
        if (body[i] !== '"') fail();
        const key = string();
        space();
        if (body[i++] !== ":") fail();
        entries.push([key, value()]);
        space();
        if (body[i] === ",") { i++; continue; }
        if (body[i++] === "}") return { entries };
        fail();
      }
    }
    if (c === "[") {
      i++;
      const items: Json[] = [];
      space();
      if (body[i] === "]") { i++; return items; }
      for (;;) {
        items.push(value());
        space();
        if (body[i] === ",") { i++; continue; }
        if (body[i++] === "]") return items;
        fail();
      }
    }
    if (c === '"') return string();
    const m = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(body.slice(i));
    if (!m) fail();
    i += m![0].length;
    return m![0] === "null" ? null : m![0] === "true" ? true : m![0] === "false" ? false : Number(m![0]);
  };
  const string = (): string => {
    const m = /^"(?:[^"\\]|\\.)*"/.exec(body.slice(i));
    if (!m) fail();
    i += m![0].length;
    return JSON.parse(m![0]) as string;
  };
  try {
    const v = value();
    space();
    // A whole object followed by a note ("…}\n\nNote: …", ilmu-glm-5.3): the object is the answer.
    return i === body.length || isEntries(v) ? { value: v } : null;
  } catch {
    return null;
  }
}

/** The first value under `key` (case and `_` ignored), or undefined. */
export function get(obj: Entries, ...keys: string[]): Json | undefined {
  const want = keys.map((k) => k.toLowerCase().replace(/_/g, ""));
  return obj.entries.find(([k]) => want.includes(k.toLowerCase().replace(/_/g, "")))?.[1];
}
