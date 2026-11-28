import type { SpendingPeriod, U64String } from "@authdiff/domain";

/** Formatea segundos en lenguaje de firmante. */
export function formatDelay(seconds: number): string {
  if (seconds === 0) return "0 segundos";
  if (seconds % 86_400 === 0) {
    const d = seconds / 86_400;
    return d === 1 ? "1 día" : `${d} días`;
  }
  if (seconds % 3_600 === 0) {
    const h = seconds / 3_600;
    return h === 1 ? "1 hora" : `${h} horas`;
  }
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}

/** Formatea unidades mínimas con BigInt, sin pasar por números decimales. */
export function formatAmount(amount: U64String, decimals: number, symbol: string): string {
  const raw = BigInt(amount);
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = raw % base;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (frac === 0n) return `${wholeStr} ${symbol}`;
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${wholeStr},${fracStr} ${symbol}`;
}

export function formatPeriod(period: SpendingPeriod): string {
  switch (period) {
    case "one_time":
      return "una sola vez";
    case "day":
      return "cada día";
    case "week":
      return "cada semana";
    case "month":
      return "cada mes";
  }
}

export function shortAddress(address: string): string {
  return address.length <= 10 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}
