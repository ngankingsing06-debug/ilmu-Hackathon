// "Remember on this phone" at checkout (pic/v3-customer/03, screen 8): the name and phone stay only in this
// browser's storage, fill the form next time, and can be forgotten. Nothing about it reaches the server.
import { describe, expect, it } from "vitest";
import { forgetMe, phoneStorage, REMEMBER_KEY, rememberMe, rememberedMe } from "./remember";

function storage(start: Record<string, string> = {}) {
  const data = new Map(Object.entries(start));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe("remembering the customer on this phone", () => {
  it("keeps the name and phone, and gives them back next time", () => {
    const s = storage();
    rememberMe(s, { name: " Mei Ling ", phone: "012-345 6789" });
    expect(rememberedMe(s)).toEqual({ name: "Mei Ling", phone: "012-345 6789" });
  });

  it("forgets them", () => {
    const s = storage();
    rememberMe(s, { name: "Mei Ling", phone: "012-345 6789" });
    forgetMe(s);
    expect(rememberedMe(s)).toBeNull();
    expect(s.data.has(REMEMBER_KEY)).toBe(false);
  });

  it("remembers nothing when the name or phone is empty", () => {
    const s = storage();
    rememberMe(s, { name: "", phone: "012-345 6789" });
    expect(rememberedMe(s)).toBeNull();
  });

  it("reads nothing from a value it did not write", () => {
    for (const value of ["not json", "[]", '{"name":1,"phone":"0123"}', `{"name":"${"x".repeat(200)}","phone":"0123"}`]) {
      expect(rememberedMe(storage({ [REMEMBER_KEY]: value }))).toBeNull();
    }
  });

  it("works without storage (private mode throws)", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => { throw new Error("denied"); } };
    expect(rememberedMe(broken)).toBeNull();
    expect(() => rememberMe(broken, { name: "Mei", phone: "0123" })).not.toThrow();
    expect(() => forgetMe(broken)).not.toThrow();
  });

  it("works without any storage: Safari with every cookie blocked throws on reaching localStorage at all", () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: Object.defineProperty({}, "localStorage", { get() { throw new Error("SecurityError"); } }) });
    try {
      const none = phoneStorage();
      expect(none).toBeNull();
      expect(rememberedMe(none)).toBeNull();
      expect(() => rememberMe(none, { name: "Mei Ling", phone: "012-345 6789" })).not.toThrow();
      expect(() => forgetMe(none)).not.toThrow();
    } finally {
      if (saved) Object.defineProperty(globalThis, "window", saved);
      else delete (globalThis as { window?: unknown }).window;
    }
  });
});
