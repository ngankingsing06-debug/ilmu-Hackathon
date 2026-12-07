// Every text the Connections screen shows is in the dictionary in Chinese and Malay: the labels and
// "Until then" lines come from the backend as data, so the source scan in ui/locale.test.ts cannot see them.
import { expect, test } from "vitest";
import { assistantWords, connectionsPage } from "../../../packages/screens/connections";
import { isTranslated } from "../../../ui/locale";

test("every service label and stand-in line on Connections is translated", () => {
  const texts = connectionsPage({}).flatMap((row) => [row.label, row.until ?? ""]);
  expect(texts.filter((text) => !isTranslated(text))).toEqual([]);
});

// Review r2 nit: the home page's AI Purchasing Assistant said "You send every message" while the agent was
// negotiating on Telegram. Its words follow the connection, in every language.
const TELEGRAM = { TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_BOT_USERNAME: "kedai_bot", TELEGRAM_WEBHOOK_SECRET: "s".repeat(32) };

test("with Telegram the assistant negotiates and the Owner's Yes orders; without it the Owner sends each message", () => {
  const on = assistantWords(TELEGRAM);
  expect(on).toMatch(/Telegram/);
  expect(on).toMatch(/until you tap Yes/);
  expect(on).not.toMatch(/You send/);
  const off = assistantWords({});
  expect(off).toMatch(/you send each message yourself/);
  expect(off).not.toBe(on);
  expect([on, off].filter((text) => !isTranslated(text))).toEqual([]);
});
