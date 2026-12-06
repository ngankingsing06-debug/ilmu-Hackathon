/**
 * Screen memory as JSON documents in Postgres (the real shop's Owner and Staff memory): Maps and Sets
 * are written as {"$map": [[key, value], …]} and {"$set": [value, …]}, so keys keep their type.
 */
export const encode = (value: unknown) =>
  JSON.stringify(value, (_key, v: unknown) => (v instanceof Map ? { $map: [...v] } : v instanceof Set ? { $set: [...v] } : v));

export const decode = (json: string): unknown =>
  JSON.parse(json, (_key, v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const keys = Object.keys(v);
      if (keys.length === 1 && keys[0] === "$map" && Array.isArray((v as { $map: unknown }).$map)) return new Map((v as { $map: [unknown, unknown][] }).$map);
      if (keys.length === 1 && keys[0] === "$set" && Array.isArray((v as { $set: unknown }).$set)) return new Set((v as { $set: unknown[] }).$set);
    }
    return v;
  });

/** Thrown when another request changed the same memory between this request's read and its write. */
export class MemoryConflict extends Error {
  constructor() {
    super("Someone else changed this at the same time. Open the page again and repeat the change.");
  }
}
