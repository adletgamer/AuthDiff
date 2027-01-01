// Fuente única de los informes que muestra la maqueta. La web y la respuesta
// MCP leen el mismo objeto, así no pueden contradecirse.
import { demoScenarios, evaluate } from "@authdiff/verification";
import type { Locale, VerificationReport } from "@authdiff/domain";

export function reportsFor(locale: Locale): VerificationReport[] {
  return demoScenarios(locale).map(evaluate);
}

export function findReport(id: string, locale: Locale): VerificationReport | undefined {
  return reportsFor(locale).find((r) => r.id === id);
}

export function scenarioFor(id: string, locale: Locale) {
  return demoScenarios(locale).find((s) => s.reportId === id);
}
