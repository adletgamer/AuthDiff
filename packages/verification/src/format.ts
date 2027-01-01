import type { Locale, SpendingPeriod, U64String } from "@authdiff/domain";

/** Elige el texto del idioma pedido. El español queda junto a su traducción. */
export function translator(locale: Locale = "es") {
  return (es: string, en: string): string => (locale === "en" ? en : es);
}

/** Formatea segundos en lenguaje de firmante. */
export function formatDelay(seconds: number, locale: Locale = "es"): string {
  const t = translator(locale);
  if (seconds === 0) return t("0 segundos", "0 seconds");
  if (seconds % 86_400 === 0) {
    const d = seconds / 86_400;
    return d === 1 ? t("1 día", "1 day") : t(`${d} días`, `${d} days`);
  }
  if (seconds % 3_600 === 0) {
    const h = seconds / 3_600;
    return h === 1 ? t("1 hora", "1 hour") : t(`${h} horas`, `${h} hours`);
  }
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}

/** Formatea unidades mínimas con BigInt, sin pasar por números decimales. */
export function formatAmount(amount: U64String, decimals: number, symbol: string, locale: Locale = "es"): string {
  const [group, point] = locale === "en" ? [",", "."] : [".", ","];
  const raw = BigInt(amount);
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = raw % base;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, group);
  if (frac === 0n) return `${wholeStr} ${symbol}`;
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${wholeStr}${point}${fracStr} ${symbol}`;
}

export function formatPeriod(period: SpendingPeriod, locale: Locale = "es"): string {
  const t = translator(locale);
  switch (period) {
    case "one_time":
      return t("una sola vez", "one time");
    case "day":
      return t("cada día", "every day");
    case "week":
      return t("cada semana", "every week");
    case "month":
      return t("cada mes", "every month");
  }
}

export function shortAddress(address: string): string {
  return address.length <= 10 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}
