export const productImageTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const productImageLimit = 8_000_000;

type Identity = { brand?: string; packaging?: string; barcode?: string; name?: string; title?: string };

function normalize(value?: string) {
  return value?.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || "";
}

function packageSize(value?: string) {
  const normalized = value?.normalize("NFKC");
  const match = normalized?.match(/(\d+(?:[.,]\d+)?)\s*(ml|kg|lb|oz|g|l)\b/i);
  if (!match) return normalize(value);
  const amount = Number(match[1]!.replace(",", "."));
  const unit = match[2]!.toLowerCase();
  const packBefore = normalized?.match(/\b(\d+)\s*(?:[×x]|packs? of)\s*\d/i)?.[1];
  const packAfter = normalized?.slice((match.index ?? 0) + match[0].length).match(/^\s*[×x]\s*(\d+)\b/i)?.[1];
  const count = packBefore ?? packAfter ?? "1";
  if (unit === "kg") return `${count}x${amount * 1000}g`;
  if (unit === "l") return `${count}x${amount * 1000}ml`;
  return `${count}x${amount}${unit}`;
}

const variants = [/\b(?:un)?salted\b/i, /\b(?:un)?sweetened\b/i, /\b(?:de)?caffeinated\b/i, /\b(?:low|full|no)[ -]fat\b/i];

export function packshotMatch(product: Identity, candidate: Identity): "conflict" | "barcode" | "brand-size" | "review" {
  const brand = normalize(product.brand);
  const barcode = normalize(product.barcode);
  const size = packageSize(product.packaging);
  const candidateBrand = normalize(candidate.brand);
  const candidateBarcode = normalize(candidate.barcode);
  const candidateSize = packageSize(candidate.packaging);
  if (variants.some((variant) => {
    const expected = normalize((product.name ?? "").match(variant)?.[0]);
    const offered = normalize((candidate.title ?? "").match(variant)?.[0]);
    return expected && offered && expected !== offered;
  })) return "conflict";
  const checks = [[brand, candidateBrand], [barcode, candidateBarcode], [size, candidateSize]];
  if (checks.some(([expected, found]) => expected && found && expected !== found)) return "conflict";
  if (barcode && barcode === candidateBarcode) return "barcode";
  if (brand && size && brand === candidateBrand && size === candidateSize) return "brand-size";
  return "review";
}
