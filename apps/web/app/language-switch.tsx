"use client";

// Cambia de idioma sin perder la página ni sus parámetros.
import { usePathname, useSearchParams } from "next/navigation";
import type { Locale } from "@/lib/locale";

export function LanguageSwitch({ locale }: { locale: Locale }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const href = (lang: Locale) => {
    const q = new URLSearchParams(search.toString());
    q.set("lang", lang);
    return `${pathname}?${q}`;
  };
  return (
    <div className="idioma" role="group" aria-label={locale === "en" ? "Language" : "Idioma"}>
      {(["es", "en"] as const).map((lang) => (
        // Enlace normal: la página entera, incluido <html lang>, cambia de idioma.
        <a key={lang} href={href(lang)} hrefLang={lang} aria-current={locale === lang ? "true" : undefined}>
          {lang.toUpperCase()}
        </a>
      ))}
    </div>
  );
}
