/**
 * ILMU picks the festivals a Malaysian baking-supplies shop stocks up for, from the events it is given, and writes
 * each card's words (research note 2026-12-07: `ilmu-mini-v3.3`, which does not browse; never a glm model, which
 * searches the web without saying so). It names events by id and never writes a date. The key travels only in the
 * Authorization header; no failure text contains it.
 */
import type { HolidayEvent } from "./events.js";
import { ICONS } from "./check.js";

export interface FestivalPicker {
  model: string;
  pick(events: HolidayEvent[], today: string): Promise<{ answer: unknown } | { failure: string }>;
}

export const DEFAULT_FESTIVAL_MODEL = "ilmu-mini-v3.3";

const SYSTEM = [
  "You help a baking-supplies shop in Malaysia (flour, butter, sugar, chocolate, cake boxes, moulds) get ready for festivals.",
  "You get a list of calendar events, each with an id. Pick only the festivals for which customers bake at home or buy baking supplies.",
  "Always pick these when the list has them: Chinese New Year (pineapple tarts, cookies), Hari Raya Aidilfitri or Puasa (kuih raya, cookies),",
  "Hari Raya Haji or Aidiladha, Deepavali (sweets, murukku), Mid-Autumn (mooncakes), Christmas Day (log cakes, cookies).",
  "You may add others home bakers really buy for, such as Valentine's Day (cakes, chocolate).",
  "Do not pick days without a baking custom: Labour Day, Merdeka or National Day, Malaysia Day, New Year's Day, royal or Sultans' birthdays,",
  "Wesak Day, Thaipusam, Good Friday, Awal Muharram, the Prophet Muhammad's Birthday, Nuzul Al-Quran, Israk Mikraj, polling days, replacement holidays.",
  "Pick the event named for the day itself: Christmas Day, not Christmas Eve; the first day of Chinese New Year, not its second day or Eve; never an event named Holiday, Eve or Day 2.",
  "Pick each festival once per year. Never write a date: name the event by its id.",
  "name: the short everyday name shoppers use, in English (CNY, Hari Raya, Hari Raya Haji, Deepavali, Mid-Autumn, Christmas, Valentine's), not the list's event name;",
  "name_zh and name_ms: the same short name in Simplified Chinese and in Bahasa Melayu (春节, Tahun Baru Cina).",
  "selling_weeks: how many weeks before the day home bakers start buying (whole number, 1 to 8; Chinese New Year about 6, Hari Raya 4, Christmas 3, Valentine's 1).",
  `icon: one of ${ICONS.join(", ")}.`,
  "blurb_en, blurb_zh (Simplified Chinese), blurb_ms (Bahasa Melayu): one short line for the shop owner, under 100 characters, about what customers bake or buy then. No dates, no prices, no numbers.",
  'Answer with JSON only: {"festivals":[{"event_uid":"...","name":"short name","name_zh":"...","name_ms":"...","selling_weeks":4,"icon":"moon","blurb_en":"...","blurb_zh":"...","blurb_ms":"..."}]}',
].join(" ");

export function ilmuFestivalPicker({
  apiKey,
  model = DEFAULT_FESTIVAL_MODEL,
  baseUrl = "https://api.ilmu.ai/v1",
  fetch: send = fetch,
  timeoutMs = 40_000,
}: { apiKey: string; model?: string; baseUrl?: string; fetch?: typeof fetch; timeoutMs?: number }): FestivalPicker {
  return {
    model,
    async pick(events, today) {
      // Short ids ("e1", "e2"): the list's own ids are long and a model miscopies them (live run 2026-12-07: CNY
      // refused as "not an event in the list"). Mapped back to the list's ids before code checks the answer.
      const list = events.map((e, i) => ({ id: `e${i + 1}`, name: e.name, day: e.day, kind: e.kind, tentative: e.tentative }));
      const uidOf = new Map(list.map((e, i) => [e.id, events[i]!.uid]));
      try {
        const response = await send(`${baseUrl}/chat/completions`, {
          method: "POST",
          signal: AbortSignal.timeout(timeoutMs),
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model, temperature: 0, response_format: { type: "json_object" },
            messages: [{ role: "system", content: SYSTEM }, { role: "user", content: JSON.stringify({ today, events: list }) }],
          }),
        });
        if (!response.ok) return { failure: `ILMU API answered ${response.status}` };
        const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
        const content = (body.choices?.[0]?.message?.content ?? "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
        try {
          return { answer: withListIds(JSON.parse(content) as unknown, uidOf) };
        } catch {
          return { failure: "ILMU's answer is not JSON" };
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "TimeoutError") return { failure: `ILMU did not answer within ${timeoutMs / 1000} s` };
        return { failure: "ILMU could not be reached" };
      }
    },
  };
}

/** The answer with each short id put back as the list's own id; an id not given stays as it was, for code to refuse. */
function withListIds(answer: unknown, uidOf: Map<string, string>): unknown {
  if (typeof answer !== "object" || answer === null || !Array.isArray((answer as { festivals?: unknown }).festivals)) return answer;
  const festivals = (answer as { festivals: unknown[] }).festivals.map((f) => {
    if (typeof f !== "object" || f === null) return f;
    const id = (f as { event_uid?: unknown }).event_uid;
    return typeof id === "string" && uidOf.has(id.trim()) ? { ...f, event_uid: uidOf.get(id.trim()) } : f;
  });
  return { ...answer, festivals };
}
