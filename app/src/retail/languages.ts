export const languages = {
  en: { name: "English", locale: "en-MY", tag: "en" },
  zh: { name: "简体中文", locale: "zh-Hans-MY", tag: "zh-Hans" },
  ms: { name: "Bahasa Melayu", locale: "ms-MY", tag: "ms" },
} as const;

export type Language = keyof typeof languages;

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(languages, value);
}

export function matchesLanguage(tag: string, preference: string) {
  try {
    const offered = new Intl.Locale(tag).maximize();
    const requested = new Intl.Locale(preference).maximize();
    return offered.language === requested.language && offered.script === requested.script;
  } catch {
    return false;
  }
}
