import { localeTags, type Locale } from "./locale";

// Small pictures for list rows (pic/01 thumbnails). Presentation only: unknown names get a neutral dot.
const PICTURES: Record<string, string> = {
  "Baker's Choice Cake Flour 1 kg": "🌾",
  "Mill House Cake Flour 1 kg": "🌾",
  "Sweet Mill Caster Sugar 1 kg": "🍬",
  "Cocoa House Dark Chocolate 500 g": "🍫",
  "Dairy Segar Unsalted Butter 250 g": "🧈",
  "Dairy Segar Whipping Cream 1 L": "🥛",
  "Kaya roll": "🥐",
  "Pandan roll": "🌀",
  "Coffee bun": "☕",
  "Egg tart": "🥧",
  "Butter croissant": "🥐",
  "Chocolate muffin": "🧁",
  Flour: "🌾",
  Butter: "🧈",
  Eggs: "🥚",
  Sugar: "🍬",
  Cream: "🥛",
  Kaya: "🥥",
  Chocolate: "🍫",
  Strawberries: "🍓",
};

export const thumb = (name: string) => PICTURES[name] ?? "•";

/** "Mon, 30 Nov" for a local date like 2026-11-30. */
export const dayLabel = (iso: string, locale: Locale = "en") => {
  const d = new Date(`${iso}T00:00:00`);
  // A date in another year shows its year, so "1 Jan" of last year is not read as next month's.
  const sameYear = d.getFullYear() === new Date().getFullYear();
  if (locale !== "en") return new Intl.DateTimeFormat(localeTags[locale], {
    weekday: "short", day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }),
  }).format(d);
  const day = d.toLocaleDateString("en-GB", sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  return `${d.toLocaleDateString("en-GB", { weekday: "short" })}, ${day}`;
};

export const shortDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
