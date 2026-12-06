// Every text the Connections screen shows is in the dictionary in Chinese and Malay: the labels and
// "Until then" lines come from the backend as data, so the source scan in ui/locale.test.ts cannot see them.
import { expect, test } from "vitest";
import { connectionsPage } from "../../../packages/screens/connections";
import { isTranslated } from "../../../ui/locale";

test("every service label and stand-in line on Connections is translated", () => {
  const texts = connectionsPage({}).flatMap((row) => [row.label, row.until ?? ""]);
  expect(texts.filter((text) => !isTranslated(text))).toEqual([]);
});
