import { test } from "node:test";
import assert from "node:assert/strict";
import { applyConfigActions, evaluate, toToolResult, aggregateVerdict } from "./evaluate.ts";
import { agentSpendingLimit, councilMigration, timeLockAdjustment } from "./fixtures.ts";
import { formatAmount, formatDelay } from "./format.ts";

test("la migración del council incumple umbral y demora", () => {
  const report = evaluate(councilMigration);
  assert.equal(report.verdict, "POLICY_VIOLATION");
  const violated = report.findings.filter((f) => f.status === "violation").map((f) => f.ruleId);
  assert.deepEqual(violated.sort(), ["min_threshold", "time_lock_range"]);
  assert.equal(report.summary, "Incumple 2 reglas de tu política.");
  const lock = report.findings.find((f) => f.ruleId === "time_lock_range");
  assert.match(lock!.message, /demora configurada de 0 segundos/);
});

test("el límite del agente incumple una sola regla y la respuesta MCP coincide", () => {
  const report = evaluate(agentSpendingLimit);
  assert.equal(report.verdict, "POLICY_VIOLATION");
  assert.equal(report.summary, "Incumple 1 regla de tu política.");
  const tool = toToolResult(report);
  assert.deepEqual(tool.violated_rules, ["spending_limits"]);
  assert.equal(tool.report_id, report.id);
});

test("ajustar la demora a 24 horas cumple", () => {
  const report = evaluate(timeLockAdjustment);
  assert.equal(report.verdict, "PASS");
});

test("una instrucción desconocida deja el informe como no concluyente", () => {
  const report = evaluate({
    ...timeLockAdjustment,
    actions: [...timeLockAdjustment.actions, { kind: "Unsupported", description: "SetRentCollector" }],
  });
  assert.equal(report.verdict, "INCONCLUSIVE");
  assert.deepEqual(report.coverage.unsupported, ["SetRentCollector"]);
});

test("una violación con evidencia prevalece sobre lo no concluyente", () => {
  assert.equal(
    aggregateVerdict([
      { ruleId: "a", status: "inconclusive", capability: "", before: "", after: "", message: "", evidence: [] },
      { ruleId: "b", status: "violation", capability: "", before: "", after: "", message: "", evidence: [] },
    ]),
    "POLICY_VIOLATION",
  );
});

test("formatos sin números decimales de JavaScript", () => {
  assert.equal(formatAmount("50000000000", 6, "USDC"), "50.000 USDC");
  assert.equal(formatAmount("1500000", 6, "USDC"), "1,5 USDC");
  assert.equal(formatDelay(172_800), "2 días");
  assert.equal(formatDelay(0), "0 segundos");
});

test("releer una propuesta ya ejecutada no duplica el límite de gasto", () => {
  const add = agentSpendingLimit.actions.find((a) => a.kind === "AddSpendingLimit");
  assert.ok(add && add.kind === "AddSpendingLimit");
  const executed = { ...agentSpendingLimit.before, spendingLimits: [add.spendingLimit] };
  const { after } = applyConfigActions(executed, agentSpendingLimit.actions);
  assert.equal(after.spendingLimits.length, 1);
  const report = evaluate({ ...agentSpendingLimit, before: executed });
  assert.match(report.summary, /^Incumple \d+ regla/);
});
