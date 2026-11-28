// Fuente única de los informes que muestra la maqueta. La web y la respuesta
// MCP leen el mismo objeto, así no pueden contradecirse.
import { DEMO_SCENARIOS, evaluate } from "@authdiff/verification";
import type { VerificationReport } from "@authdiff/domain";

export const REPORTS: VerificationReport[] = DEMO_SCENARIOS.map(evaluate);

export function findReport(id: string): VerificationReport | undefined {
  return REPORTS.find((r) => r.id === id);
}

export function scenarioFor(id: string) {
  return DEMO_SCENARIOS.find((s) => s.reportId === id);
}
