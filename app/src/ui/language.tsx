"use client";
import { createContext, useContext, type ReactNode } from "react";
import { translate, type Locale } from "./locale";

const LanguageContext = createContext<Locale>("en");
export const useLanguage = () => useContext(LanguageContext);
export function LanguageProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LanguageContext.Provider value={locale}>{children}</LanguageContext.Provider>;
}
export function Text({ children, values }: { children: string; values?: Record<string, string | number> }) {
  return translate(useLanguage(), children, values);
}
export function LanguagePicker({ locale, save }: { locale: Locale; save: (form: FormData) => Promise<void> }) {
  return (
    <form action={save} className="language-picker">
      <label className="visually-hidden" htmlFor="stockvia-language">{translate(locale, "Language")}</label>
      <select key={locale} id="stockvia-language" name="language" defaultValue={locale} onChange={(event) => event.currentTarget.form?.requestSubmit()}>
        <option value="en" lang="en">English</option>
        <option value="zh" lang="zh-Hans">简体中文</option>
        <option value="ms" lang="ms">Bahasa Melayu</option>
      </select>
    </form>
  );
}
