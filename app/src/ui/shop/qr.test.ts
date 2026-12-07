// The counter QR (grilling-log Q55, Q59; pic/v3-customer/04): a permanent code for the fixed address /qr.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { counterAddress, counterOrigin, qrModules } from "./qr";

describe("where printed codes point (Q59)", () => {
  it("the shop's own address, unless STOCKVIA_QR_ORIGIN keeps them on the vercel.app address", () => {
    expect(counterOrigin(undefined, "https://kedai-roti.vercel.app")).toBe("https://kedai-roti.vercel.app");
    expect(counterOrigin("  ", "https://kedai-roti.vercel.app")).toBe("https://kedai-roti.vercel.app");
    expect(counterOrigin("https://kedai-roti.vercel.app/", "https://kedairoti.my")).toBe("https://kedai-roti.vercel.app");
  });

  it("refuses an address a phone cannot open", () => {
    expect(() => counterOrigin("kedai-roti.vercel.app", "https://kedairoti.my")).toThrow(/STOCKVIA_QR_ORIGIN/);
    expect(() => counterOrigin("ftp://kedai-roti.vercel.app", "https://kedairoti.my")).toThrow(/STOCKVIA_QR_ORIGIN/);
    expect(() => counterOrigin("http://kedai-roti.vercel.app", "https://kedairoti.my")).toThrow(/https/);
    expect(counterOrigin("http://localhost:3994", "https://kedairoti.my")).toBe("http://localhost:3994");
  });
});

describe("the counter QR's address", () => {
  it("is the shop's own origin with the fixed path /qr, whatever path the shop's address has", () => {
    expect(counterAddress("https://kedai-roti.vercel.app")).toEqual({ url: "https://kedai-roti.vercel.app/qr", shown: "kedai-roti.vercel.app/qr" });
    expect(counterAddress("https://kedai-roti.vercel.app/shop/")).toEqual({ url: "https://kedai-roti.vercel.app/qr", shown: "kedai-roti.vercel.app/qr" });
    expect(counterAddress("http://localhost:3994").shown).toBe("localhost:3994/qr");
  });
});

describe("the QR's modules", () => {
  const qr = qrModules("https://kedai-roti.vercel.app/qr");

  it("is a square with the standard 4-module quiet zone all round", () => {
    const inner = qr.size - 8;
    expect((inner - 17) % 4).toBe(0); // a QR version's side is 17 + 4 × version
    const dark = (x: number, y: number) => qr.dark.has(`${x},${y}`);
    for (let i = 0; i < qr.size; i++) {
      for (const edge of [0, 1, 2, 3, qr.size - 4, qr.size - 3, qr.size - 2, qr.size - 1]) {
        expect(dark(i, edge)).toBe(false);
        expect(dark(edge, i)).toBe(false);
      }
    }
  });

  it("has the three finder squares a phone camera looks for", () => {
    const dark = (x: number, y: number) => qr.dark.has(`${x},${y}`);
    const corners = [[4, 4], [qr.size - 11, 4], [4, qr.size - 11]] as const;
    for (const [x, y] of corners) {
      // A 7×7 dark ring, a light ring inside it, and a 3×3 dark centre.
      expect(dark(x, y) && dark(x + 6, y) && dark(x, y + 6) && dark(x + 6, y + 6)).toBe(true);
      expect(dark(x + 1, y + 1) || dark(x + 5, y + 5)).toBe(false);
      expect(dark(x + 3, y + 3) && dark(x + 2, y + 2) && dark(x + 4, y + 4)).toBe(true);
    }
  });

  it("draws one path of unit squares, the same for the same address", () => {
    expect(qr.path).toMatch(/^(M\d+ \d+h1v1h-1z)+$/);
    expect(qr.path.split("M").length - 1).toBe(qr.dark.size);
    expect(qrModules("https://kedai-roti.vercel.app/qr").path).toBe(qr.path);
    expect(qrModules("https://other.vercel.app/qr").path).not.toBe(qr.path);
  });
});

describe("the code a phone reads (review r2: the tests only compared the encoder with itself)", () => {
  it("is still the code OpenCV decoded to the address, for a fixed address", () => {
    // Golden: this address encoded (M, quiet zone 4), drawn and decoded by OpenCV 4.13 QRCodeDetector back to
    // https://kedai-roti.vercel.app/qr on 2026-12-07. A new encoder or setting that changes a module fails here; check
    // the new code with a decoder before updating the fingerprint.
    const qr = qrModules("https://kedai-roti.vercel.app/qr");
    expect(qr.size).toBe(37);
    expect(createHash("sha256").update(qr.path).digest("hex")).toBe("a3f3bb17a8dda4bb40d3e0a01ea9bf3c734338b378f118c9de546c2c5834b0d4");
  });
});
