// Small pictures for list rows (pic/01 thumbnails). Presentation only: unknown names get a neutral dot.
const PICTURES: Record<string, string> = {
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
export const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  // A date in another year shows its year, so "1 Jan" of last year is not read as next month's.
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const day = d.toLocaleDateString("en-GB", sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  return `${d.toLocaleDateString("en-GB", { weekday: "short" })}, ${day}`;
};

export const shortDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
