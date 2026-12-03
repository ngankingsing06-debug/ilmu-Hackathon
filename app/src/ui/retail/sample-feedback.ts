type Translate = (message: string, values?: readonly unknown[]) => string;

// Keep record identifiers intact while localizing sample validation messages.
const validation: [RegExp, string, boolean?][] = [
  [/^SKU (.+) does not exist\.$/, "SKU {0} does not exist."],
  [/^SKU (.+) is archived\.$/, "SKU {0} is archived."],
  [/^Transaction (.+) was already imported with different details\.$/, "Transaction {0} was already imported with different details."],
  [/^(.+) is required\.$/, "{0} is required.", true],
  [/^(.+) could not be found\.$/, "{0} could not be found.", true],
  [/^(.+) must be a valid non-negative amount\.$/, "{0} must be a valid non-negative amount.", true],
  [/^(.+) must be non-negative with up to three decimal places\.$/, "{0} must be non-negative with up to three decimal places.", true],
  [/^(.+) must be positive with up to three decimal places\.$/, "{0} must be positive with up to three decimal places.", true],
  [/^(.+) must be a valid date in YYYY-MM-DD format\.$/, "{0} must be a valid date in YYYY-MM-DD format.", true],
  [/^Not enough expired stock for (.+)\.$/, "Not enough expired stock for {0}."],
  [/^Not enough available stock for (.+)\.$/, "Not enough available stock for {0}."],
  [/^(.+) is archived\.$/, "{0} is archived."],
  [/^Cannot move an order from (.+) to (.+)\.$/, "Cannot move an order from {0} to {1}.", true],
];

export function sampleFeedback(t: Translate, message: string): string {
  const direct = t(message);
  if (direct !== message) return direct;
  const row = /^CSV row (\d+): (.+)$/.exec(message);
  if (row) return t("CSV row {0}: {1}", [row[1], sampleFeedback(t, row[2]!)]);
  for (const [pattern, template, localizeValues] of validation) {
    const match = pattern.exec(message);
    if (match) return t(template, match.slice(1).map((value) => localizeValues ? t(value) : value));
  }
  return message;
}
