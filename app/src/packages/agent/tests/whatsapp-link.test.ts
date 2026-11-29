import { describe, expect, test } from "vitest";
import { whatsappLink } from "../index.js";

describe("whatsappLink: the wa.me link the Owner taps to open WhatsApp with the text filled in", () => {
  test("URL-encodes spaces, newlines and '&' in the text", () => {
    expect(whatsappLink("60123456789", "Hi Ali & Co\nSee you")).toBe(
      "https://wa.me/60123456789?text=Hi%20Ali%20%26%20Co%0ASee%20you",
    );
  });

  test("accepts the shortest (8 digits) and longest (15 digits) numbers", () => {
    expect(whatsappLink("12345678", "ok")).toBe("https://wa.me/12345678?text=ok");
    expect(whatsappLink("123456789012345", "ok")).toBe("https://wa.me/123456789012345?text=ok");
  });

  test("a number with a leading '+' throws", () => {
    expect(() => whatsappLink("+60123456789", "ok")).toThrow();
  });

  test("a number with letters, spaces or dashes throws", () => {
    expect(() => whatsappLink("6012345678a", "ok")).toThrow();
    expect(() => whatsappLink("6012 345 6789", "ok")).toThrow();
    expect(() => whatsappLink("6012-3456789", "ok")).toThrow();
  });

  test("a number shorter than 8 or longer than 15 digits throws", () => {
    expect(() => whatsappLink("1234567", "ok")).toThrow();
    expect(() => whatsappLink("1234567890123456", "ok")).toThrow();
    expect(() => whatsappLink("", "ok")).toThrow();
  });
});
