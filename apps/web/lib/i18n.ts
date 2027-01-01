// Idioma de la petición en curso (cookie que fija proxy.ts o el selector).
import { cookies } from "next/headers";
import { translator } from "@authdiff/verification";
import { LOCALE_COOKIE, parseLocale, type Locale } from "./locale";

export async function getLocale(): Promise<Locale> {
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}

export async function getTranslator() {
  const locale = await getLocale();
  return { locale, t: translator(locale) };
}
