/**
 * The sample reader, used when no ILMU key is set: it answers only the demo's known replies, with
 * the JSON a model would give, through the same checks as a real answer. Any other text stays with
 * the Owner, so the demo never pretends to read a message it was not prepared for.
 */
import { parseQuoteReading, type QuoteReader } from "./index.js";

/** `answers`: reply text → the model-style JSON answer for it. */
export function sampleQuoteReader(answers: Record<string, string>): QuoteReader {
  const known = new Map(Object.entries(answers).map(([text, answer]) => [text.trim(), answer]));
  return {
    async read(text, context) {
      const answer = known.get(text.trim());
      if (answer === undefined) return { ok: false, reason: "The built-in reader only knows its own example replies: read this one yourself" };
      const reading = parseQuoteReading(answer, { text, today: context.today });
      return reading ? { ok: true, reading } : { ok: false, reason: "The sample answer is not a JSON object" };
    },
    async readScreenshot() {
      return { ok: false, reason: "Reading screenshots needs ILMU_API_KEY: paste the text instead" };
    },
  };
}

/**
 * The real shop's reader while ILMU_API_KEY is not set (ADR-0012 stand-in): it reads nothing and says
 * so, and the Owner types the prices from the reply.
 */
export function standInQuoteReader(): QuoteReader {
  return {
    async read() {
      return { ok: false, reason: "Reading replies is not connected (ILMU): type the prices from this reply yourself" };
    },
    async readScreenshot() {
      return { ok: false, reason: "Reading replies is not connected (ILMU): type the prices from this screenshot yourself" };
    },
  };
}
