// Idioma de la interfaz. Puro: lo usan la web, las rutas y los componentes de cliente.
import type { Locale } from "@authdiff/domain";

export type { Locale };
export const LOCALE_COOKIE = "authdiff_lang";

export function parseLocale(value: string | null | undefined): Locale {
  return value === "en" ? "en" : "es";
}
