import { test } from "node:test";
import assert from "node:assert/strict";
import { applyConfigActions, evaluate, toToolResult, aggregateVerdict } from "./evaluate.ts";
import { agentSpendingLimit, councilMigration, POLICY, timeLockAdjustment } from "./fixtures.ts";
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

test("simulación: evidencia por límite, rechazos sin causa descartados y discrepancia no concluyente", () => {
  const add = agentSpendingLimit.actions.find((a) => a.kind === "AddSpendingLimit");
  assert.ok(add && add.kind === "AddSpendingLimit");
  const tag = `${add.spendingLimit.address.slice(0, 4)}…${add.spendingLimit.address.slice(-4)}`;
  const sim = (observedThreshold: number) => ({
    executedHere: true,
    observedAfter: { threshold: observedThreshold, timeLockSeconds: agentSpendingLimit.before.timeLockSeconds, voters: 5, configAuthority: null },
    evidenceByRule: {
      spending_limits: [
        { kind: "simulated_operation" as const, simulated: true, description: `Un miembro del límite ${tag} pagó a una dirección nueva.`, outcome: "accepted" as const },
        { kind: "simulated_operation" as const, simulated: true, description: `Límite ZZZZ…ZZZZ de otra cuenta.`, outcome: "accepted" as const },
        { kind: "simulated_operation" as const, simulated: true, description: `Un miembro del límite ${tag} falló.`, outcome: "rejected" as const, rejectionCause: "sin identificar" },
      ],
    },
  });

  const ok = evaluate({ ...agentSpendingLimit, simulation: sim(agentSpendingLimit.before.threshold) });
  const limit = ok.findings.find((f) => f.ruleId === "spending_limits");
  assert.ok(limit);
  const simulated = limit.evidence.filter((e) => e.simulated);
  assert.equal(simulated.length, 1, "solo la evidencia de su propio límite, sin el rechazo sin causa");
  assert.ok(ok.coverage.limitations.some((l) => /se descartó/.test(l)));
  assert.equal(ok.verdict, "POLICY_VIOLATION");

  const off = evaluate({ ...agentSpendingLimit, simulation: sim(agentSpendingLimit.before.threshold + 1) });
  assert.ok(off.findings.some((f) => f.ruleId === "state_consistency" && f.status === "inconclusive"));
});

test("toToolResult no repite reglas cuando varios hallazgos incumplen la misma", () => {
  const base = evaluate(agentSpendingLimit);
  const limit = base.findings.find((f) => f.ruleId === "spending_limits");
  assert.ok(limit);
  const twice = { ...base, findings: [...base.findings, { ...limit, subject: "otro" }] };
  const rules = toToolResult(twice).violated_rules;
  assert.equal(rules.filter((r) => r === "spending_limits").length, 1);
});

// --- Casos que antes daban PASS ---------------------------------------------

const baseLimit = (() => {
  const add = agentSpendingLimit.actions.find((a) => a.kind === "AddSpendingLimit");
  assert.ok(add && add.kind === "AddSpendingLimit");
  // Un límite que por sí solo cumple: destino aprobado y justo en el máximo.
  return {
    ...add.spendingLimit,
    amount: POLICY.rules.spendingLimits.maxAmountByMint[add.spendingLimit.mint]!,
    destinations: [POLICY.rules.spendingLimits.allowedDestinations[0]!],
  };
})();
const limits = (n: number, amount = baseLimit.amount) =>
  Array.from({ length: n }, (_, i) => ({ ...baseLimit, address: `Lim${i}x`.padEnd(44, "1"), amount }));
const adding = (list: ReturnType<typeof limits>) => ({
  ...timeLockAdjustment,
  actions: list.map((spendingLimit) => ({ kind: "AddSpendingLimit" as const, spendingLimit })),
});

test("un solo límite en el máximo cumple", () => {
  assert.equal(evaluate(adding(limits(1))).verdict, "PASS");
});

test("varios límites no esquivan el máximo por token", () => {
  const report = evaluate(adding(limits(20)));
  assert.equal(report.verdict, "POLICY_VIOLATION");
  assert.equal(report.summary, "Incumple 1 regla de tu política.");
  const total = report.findings.filter((f) => f.status === "violation");
  assert.equal(total.length, 1);
  assert.match(total[0]!.message, /20 límites.*200\.000 USDC.*10\.000 USDC/);
});

test("la suma cuenta los límites que ya existían, y sumar hasta el máximo cumple", () => {
  const half = String(BigInt(baseLimit.amount) / 2n);
  const [a, b] = limits(2, half);
  const before = { ...timeLockAdjustment.before, spendingLimits: [a!] };
  assert.equal(evaluate({ ...adding([b!]), before }).verdict, "PASS");
  const [c, d] = limits(2);
  const over = evaluate({ ...adding([d!]), before: { ...before, spendingLimits: [c!] } });
  assert.equal(over.verdict, "POLICY_VIOLATION");
});

test("cambiar los permisos de un miembro pide revisión", () => {
  const member = timeLockAdjustment.before.members[0]!;
  const report = evaluate({
    ...timeLockAdjustment,
    actions: [
      { kind: "RemoveMember", address: member.address },
      { kind: "AddMember", member: { address: member.address, permissions: { initiate: true, vote: true, execute: false } } },
    ],
  });
  assert.equal(report.verdict, "REVIEW_REQUIRED");
  const finding = report.findings.find((f) => f.ruleId === "member_changes")!;
  assert.match(finding.after, /proponer, votar, ejecutar → proponer, votar/);
});

test("volver a agregar un miembro con los mismos permisos no es un cambio", () => {
  const member = timeLockAdjustment.before.members[0]!;
  const report = evaluate({
    ...timeLockAdjustment,
    actions: [{ kind: "RemoveMember", address: member.address }, { kind: "AddMember", member }],
  });
  assert.equal(report.verdict, "PASS");
});

test("si no se leyeron los límites existentes no hay PASS ni se afirma que no quedan", () => {
  const report = evaluate({ ...timeLockAdjustment, spendingLimitsUnknown: true });
  assert.equal(report.verdict, "INCONCLUSIVE");
  assert.ok(!report.findings.some((f) => f.message.includes("No queda ningún límite")));
  assert.ok(!report.coverage.checked.includes("spending_limits"));
});
