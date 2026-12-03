"use server";
import { cookies } from "next/headers";
import { languageCookie, localeFrom } from "../ui/locale";

export async function currentLanguage() {
  return localeFrom((await cookies()).get(languageCookie)?.value);
}

export async function saveLanguage(form: FormData) {
  (await cookies()).set(languageCookie, localeFrom(form.get("language")), {
    path: "/", sameSite: "lax", httpOnly: true, maxAge: 365 * 24 * 60 * 60,
  });
}
