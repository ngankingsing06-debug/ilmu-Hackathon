"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { isLanguage, languages, type Language } from "../../retail/languages";
import messages from "./messages.json";

const key = "stockvia.interface-language";
const notify = "stockvia-language-change";
type Translate = (message: string, values?: readonly unknown[]) => string;
const translations: Record<string, readonly string[]> = messages;
let choice: Language | undefined;

export function currentLanguage(): Language {
  if (choice) return choice;
  try {
    const saved = window.localStorage.getItem(key);
    return isLanguage(saved) ? saved : "en";
  } catch {
    return "en";
  }
}

function subscribe(listener: () => void) {
  function update(event: StorageEvent) {
    if (event.key === key || event.key === null) {
      choice = undefined;
      listener();
    }
  }
  window.addEventListener("storage", update);
  window.addEventListener(notify, listener);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(notify, listener);
  };
}

function setLanguage(value: Language) {
  choice = value;
  try { window.localStorage.setItem(key, value); } catch { /* The preference lasts for the open tab. */ }
  window.dispatchEvent(new Event(notify));
}

export function translate(language: Language, message: string, values: readonly unknown[] = []) {
  const localized = Object.hasOwn(translations, message) ? translations[message] : undefined;
  const text = language === "en" ? message : localized?.[language === "zh" ? 0 : 1] ?? message;
  return values.length ? text.replace(/\{(\d+)\}/g, (match, index: string) =>
    Number(index) < values.length ? String(values[Number(index)] ?? "") : match) : text;
}

const context = createContext<{ language: Language; locale: string; ready: boolean; t: Translate; setLanguage: (value: Language) => void }>({
  language: "en", locale: languages.en.locale, ready: false, t: (message, values) => translate("en", message, values), setLanguage,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const preference = useSyncExternalStore<Language | undefined>(subscribe, currentLanguage, () => undefined);
  const language = preference ?? "en";
  const t = useCallback<Translate>((message, values) => translate(language, message, values), [language]);
  const value = useMemo(() => ({ language, locale: languages[language].locale, ready: preference !== undefined, t, setLanguage }), [language, preference, t]);
  useEffect(() => {
    const originalLang = document.documentElement.lang;
    const originalTitle = document.title;
    document.documentElement.lang = languages[language].tag;
    document.title = t("Stockvia | Retail operations");
    return () => {
      document.documentElement.lang = originalLang;
      document.title = originalTitle;
    };
  }, [language, t]);
  useEffect(() => {
    function field(event: Event) {
      const target = event.target;
      return (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) && target.closest(".rp") ? target : undefined;
    }
    function clear(event: Event) { field(event)?.setCustomValidity(""); }
    function invalid(event: Event) {
      const target = field(event);
      if (!target) return;
      target.setCustomValidity("");
      const validity = target.validity;
      const message = validity.valueMissing ? "Fill in this field."
        : validity.typeMismatch ? "Enter a valid value for this field."
        : validity.patternMismatch ? "Use the required format for this field."
        : validity.rangeOverflow ? "Enter a value at or below the maximum."
        : validity.rangeUnderflow ? "Enter a value at or above the minimum."
        : validity.stepMismatch || validity.badInput ? "Enter a valid number."
        : validity.tooLong ? "Shorten this value." : "";
      if (message) target.setCustomValidity(t(message));
    }
    document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(".rp input, .rp select, .rp textarea").forEach((item) => item.setCustomValidity(""));
    document.addEventListener("input", clear, true);
    document.addEventListener("change", clear, true);
    document.addEventListener("invalid", invalid, true);
    return () => {
      document.removeEventListener("input", clear, true);
      document.removeEventListener("change", clear, true);
      document.removeEventListener("invalid", invalid, true);
    };
  }, [t]);
  return <context.Provider value={value}>{children}</context.Provider>;
}

export function useLanguage() {
  return useContext(context);
}

export function useSampleFormat() {
  const { locale } = useLanguage();
  return useMemo(() => {
    const money = new Intl.NumberFormat(locale, { style: "currency", currency: "MYR" });
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
    const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
    const day = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
    const short = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
    const formatDay = (value: string | undefined, formatter: Intl.DateTimeFormat) => {
      if (!value) return "—";
      const parsed = new Date(`${value.slice(0, 10)}T00:00:00Z`);
      return Number.isNaN(parsed.valueOf()) ? "—" : formatter.format(parsed);
    };
    return {
      money: (value: number) => money.format(value), number, percent, units: (value: number) => number.format(value),
      displayQty: (value: number) => number.format(value),
      displayDate: (value?: string) => formatDay(value, day),
      orderDate: (value: string) => formatDay(value, day),
      dayLabel: (value: string) => formatDay(value, short),
      longDate: new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }),
    };
  }, [locale]);
}

export function LanguageSelect({ header = false }: { header?: boolean }) {
  const { t, language, ready, setLanguage } = useLanguage();
  return <label className={header ? "rp-header-language" : "rp-field"}>
    <span className={header ? "rp-sr-only" : undefined}>{t("Interface language")}</span>
    {header && <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></svg>}
    {header && <span className="rp-language-code" aria-hidden="true">{language === "zh" ? "中文" : language === "ms" ? "BM" : "EN"}</span>}
    <select name="interface-language" value={language} disabled={!ready} onChange={(event) => { if (isLanguage(event.target.value)) setLanguage(event.target.value); }}>
      {Object.entries(languages).map(([id, item]) => <option key={id} value={id} lang={item.tag}>{item.name}</option>)}
    </select>
  </label>;
}
