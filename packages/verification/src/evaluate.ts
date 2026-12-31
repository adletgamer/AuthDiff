import {
  ENGINE_VERSION,
  type Address,
  type ConfigAction,
  type Coverage,
  type Evidence,
  type Finding,
  type MemberPermissions,
  type MultisigSnapshot,
  type PolicyVersion,
  type ReportSubject,
  type SimulationResult,
  type SpendingLimitSnapshot,
  type StateCapture,
  type Verdict,
  type VerificationReport,
} from "@authdiff/domain";
import { formatAmount, formatDelay, formatPeriod, shortAddress } from "./format.ts";

export interface TokenInfo {
  symbol: string;
  decimals: number;
}

export interface EvaluationInput {
  reportId: string;
  createdAt: string;
  subject: ReportSubject;
  policy: PolicyVersion;
  before: MultisigSnapshot;
  actions: ConfigAction[];
  tokens: Record<Address, TokenInfo>;
  stateCapture: StateCapture;
  scenario: "demo" | "live";
  /** Resultado del worker de simulación, si ya corrió. */
  simulation?: SimulationResult;
  /** true si no se pudieron leer los límites de gasto que ya existen: no se puede concluir sobre ellos. */
  spendingLimitsUnknown?: boolean;
  /** Límites de cobertura detectados al leer el estado (por ejemplo, límites de gasto no leídos). */
  extraLimitations?: string[];
}

export interface AppliedConfig {
  after: MultisigSnapshot;
  unsupported: string[];
}

/**
 * Calcula la configuración resultante de aplicar las acciones decodificadas.
 * Es la predicción del cambio; la simulación en Surfpool la confirma después.
 */
export function applyConfigActions(before: MultisigSnapshot, actions: ConfigAction[]): AppliedConfig {
  const after: MultisigSnapshot = structuredClone(before);
  const unsupported: string[] = [];

  for (const action of actions) {
    switch (action.kind) {
      case "AddMember":
        after.members = [
          ...after.members.filter((m) => m.address !== action.member.address),
          action.member,
        ];
        break;
      case "RemoveMember":
        after.members = after.members.filter((m) => m.address !== action.address);
        break;
      case "ChangeThreshold":
        after.threshold = action.newThreshold;
        break;
      case "SetTimeLock":
        after.timeLockSeconds = action.newTimeLockSeconds;
        break;
      case "AddSpendingLimit":
        // Mismo PDA = misma cuenta: reemplaza (ocurre al releer una propuesta ya ejecutada).
        after.spendingLimits = [
          ...after.spendingLimits.filter((s) => s.address !== action.spendingLimit.address),
          action.spendingLimit,
        ];
        break;
      case "RemoveSpendingLimit":
        after.spendingLimits = after.spendingLimits.filter((s) => s.address !== action.address);
        break;
      case "Unsupported":
        unsupported.push(action.description);
        break;
    }
  }
  return { after, unsupported };
}

function firmas(n: number): string {
  return n === 1 ? "firma" : "firmas";
}

function voters(snapshot: MultisigSnapshot): number {
  return snapshot.members.filter((m) => m.permissions.vote).length;
}

function describeApproval(snapshot: MultisigSnapshot): string {
  return `${snapshot.threshold} de ${voters(snapshot)} ${firmas(voters(snapshot))}, demora de ${formatDelay(snapshot.timeLockSeconds)}`;
}

function decoded(description: string): Evidence {
  return { kind: "decoded_instruction", description, simulated: false };
}

function diff(description: string): Evidence {
  return { kind: "state_diff", description, simulated: false };
}

function describeLimit(limit: SpendingLimitSnapshot, tokens: Record<Address, TokenInfo>): string {
  const token = tokens[limit.mint];
  const amount = token
    ? formatAmount(limit.amount, token.decimals, token.symbol)
    : `${limit.amount} unidades de ${shortAddress(limit.mint)}`;
  const dest =
    limit.destinations.length === 0
      ? "a cualquier destino"
      : `a ${limit.destinations.length} ${limit.destinations.length === 1 ? "destino" : "destinos"}`;
  const who = limit.members.map(shortAddress).join(", ");
  return `${who} puede mover ${amount} ${formatPeriod(limit.period)} ${dest}, sin propuesta`;
}

function thresholdFinding(input: EvaluationInput, after: MultisigSnapshot): Finding {
  const { before, policy, actions } = input;
  const min = policy.rules.minThreshold;
  const changed = actions.some((a) => a.kind === "ChangeThreshold" || a.kind === "AddMember" || a.kind === "RemoveMember");
  const evidence: Evidence[] = [];
  for (const a of actions) {
    if (a.kind === "ChangeThreshold") evidence.push(decoded(`ChangeThreshold: ${before.threshold} → ${a.newThreshold}`));
  }
  evidence.push(diff(`Umbral ${before.threshold} → ${after.threshold}; votantes ${voters(before)} → ${voters(after)}`));

  const base = {
    ruleId: "min_threshold",
    capability: "Aprobar y ejecutar propuestas (mover fondos de las bóvedas, cambiar la configuración)",
    before: describeApproval(before),
    after: describeApproval(after),
    evidence,
  };

  if (after.threshold > voters(after)) {
    return {
      ...base,
      status: "review",
      message: `El umbral (${after.threshold}) supera a los votantes (${voters(after)}). Squads debería rechazar el cambio; confírmalo en la simulación.`,
    };
  }
  if (after.threshold < min) {
    return {
      ...base,
      status: "violation",
      message: changed
        ? `El umbral pasa a ${after.threshold} ${firmas(after.threshold)}; tu política exige al menos ${min}.`
        : `El umbral ya era de ${after.threshold} ${firmas(after.threshold)} y tu política exige al menos ${min}.`,
    };
  }
  return { ...base, status: "pass", message: `El umbral queda en ${after.threshold} ${firmas(after.threshold)}; tu política exige al menos ${min}.` };
}

function timeLockFinding(input: EvaluationInput, after: MultisigSnapshot): Finding {
  const { before, policy, actions } = input;
  const { minTimeLockSeconds: min, maxTimeLockSeconds: max } = policy.rules;
  const evidence: Evidence[] = [];
  for (const a of actions) {
    if (a.kind === "SetTimeLock") {
      evidence.push(decoded(`SetTimeLock: ${before.timeLockSeconds} s → ${a.newTimeLockSeconds} s`));
    }
  }
  evidence.push(diff(`Demora ${before.timeLockSeconds} s → ${after.timeLockSeconds} s`));
  const base = {
    ruleId: "time_lock_range",
    capability: "Tiempo para detectar y cancelar una propuesta aprobada",
    before: formatDelay(before.timeLockSeconds),
    after: formatDelay(after.timeLockSeconds),
    evidence,
  };
  if (after.timeLockSeconds < min) {
    return {
      ...base,
      status: "violation",
      message: `El multisig tendrá una demora configurada de ${formatDelay(after.timeLockSeconds)}; tu política exige al menos ${formatDelay(min)}.`,
    };
  }
  if (after.timeLockSeconds > max) {
    return {
      ...base,
      status: "violation",
      message: `La demora pasa a ${formatDelay(after.timeLockSeconds)}; tu política permite como máximo ${formatDelay(max)}, para no bloquear los fondos.`,
    };
  }
  return { ...base, status: "pass", message: `La demora queda en ${formatDelay(after.timeLockSeconds)}, dentro de tu política.` };
}

function configAuthorityFinding(input: EvaluationInput, after: MultisigSnapshot): Finding {
  const allowed = input.policy.rules.allowedConfigAuthorities;
  const authority = after.configAuthority;
  const describe = (a: Address | null) => (a === null ? "Solo el propio multisig, con su umbral" : `La llave ${shortAddress(a)}, sola`);
  const base = {
    ruleId: "config_authority",
    capability: "Cambiar miembros, umbral y límites de gasto",
    before: describe(input.before.configAuthority),
    after: describe(authority),
    evidence: [diff(`config_authority: ${input.before.configAuthority ?? "ninguna"} → ${authority ?? "ninguna"}`)],
  };
  if (authority === null || allowed.includes(authority)) {
    return { ...base, status: "pass", message: "Ninguna llave no aprobada controla la configuración." };
  }
  return {
    ...base,
    status: "violation",
    message: `La llave ${shortAddress(authority)} puede cambiar la configuración sin pasar por el umbral, y tu política no la aprueba.`,
  };
}

function spendingLimitFindings(input: EvaluationInput, after: MultisigSnapshot): Finding[] {
  const rules = input.policy.rules.spendingLimits;
  const beforeAddrs = new Set(input.before.spendingLimits.map((s) => s.address));
  const findings: Finding[] = [];

  if (after.spendingLimits.length === 0) {
    // Sin haber leído los límites existentes no se puede afirmar que no quede ninguno.
    if (input.spendingLimitsUnknown) return [];
    return [
      {
        ruleId: "spending_limits",
        status: "pass",
        capability: "Gastar sin propuesta (límites de gasto)",
        before: input.before.spendingLimits.length === 0 ? "Nadie" : `${input.before.spendingLimits.length} límites`,
        after: "Nadie",
        message: "No queda ningún límite de gasto activo.",
        evidence: [diff("Sin límites de gasto después del cambio")],
      },
    ];
  }

  for (const limit of after.spendingLimits) {
    const isNew = !beforeAddrs.has(limit.address);
    const evidence: Evidence[] = [];
    if (isNew) evidence.push(decoded(`AddSpendingLimit ${shortAddress(limit.address)}`));
    evidence.push(diff(describeLimit(limit, input.tokens)));
    const base = {
      ruleId: "spending_limits",
      subject: limit.address,
      capability: "Gastar sin propuesta (límites de gasto)",
      before: isNew ? "Nadie con este límite" : describeLimit(limit, input.tokens),
      after: describeLimit(limit, input.tokens),
      evidence,
    };

    const problems: string[] = [];
    if (rules.requireDestinationAllowlist && limit.destinations.length === 0) {
      problems.push("permite pagar a cualquier destino y tu política exige destinos aprobados");
    }
    const unapproved = limit.destinations.filter((d) => !rules.allowedDestinations.includes(d));
    if (unapproved.length > 0) {
      problems.push(`incluye ${unapproved.length} ${unapproved.length === 1 ? "destino no aprobado" : "destinos no aprobados"}`);
    }
    const max = rules.maxAmountByMint[limit.mint];
    if (max !== undefined && BigInt(limit.amount) > BigInt(max)) {
      const token = input.tokens[limit.mint];
      const maxStr = token ? formatAmount(max, token.decimals, token.symbol) : max;
      problems.push(`supera el máximo de ${maxStr} por periodo`);
    }

    if (problems.length > 0) {
      findings.push({ ...base, status: "violation", message: `Este límite ${problems.join("; ")}.` });
    } else if (max === undefined) {
      findings.push({
        ...base,
        status: "review",
        message: "Tu política no fija un monto máximo para este token. Define una regla antes de aprobar.",
      });
    } else {
      findings.push({ ...base, status: "pass", message: "El límite respeta destinos y monto de tu política." });
    }
  }
  findings.push(...spendingTotalFindings(input, after));
  return findings;
}

/**
 * El máximo por token no puede esquivarse repartiendo el monto en varios límites:
 * cada límite se puede usar sin esperar a los demás, así que lo expuesto es la suma.
 */
function spendingTotalFindings(input: EvaluationInput, after: MultisigSnapshot): Finding[] {
  const rules = input.policy.rules.spendingLimits;
  const total = (list: SpendingLimitSnapshot[]) => list.reduce((sum, l) => sum + BigInt(l.amount), 0n);
  const findings: Finding[] = [];

  for (const mint of new Set(after.spendingLimits.map((l) => l.mint))) {
    const max = rules.maxAmountByMint[mint];
    const limits = after.spendingLimits.filter((l) => l.mint === mint);
    // Con un solo límite ya lo compara su propio hallazgo.
    if (max === undefined || limits.length < 2 || total(limits) <= BigInt(max)) continue;

    const token = input.tokens[mint];
    const amount = (raw: bigint | string) =>
      token ? formatAmount(String(raw), token.decimals, token.symbol) : `${raw} unidades de ${shortAddress(mint)}`;
    const earlier = input.before.spendingLimits.filter((l) => l.mint === mint);
    const after_ = `${amount(total(limits))} en ${limits.length} límites`;
    findings.push({
      ruleId: "spending_limits",
      subject: mint,
      status: "violation",
      capability: "Total que se puede gastar sin propuesta, por token",
      before: earlier.length === 0 ? "Nada" : amount(total(earlier)),
      after: after_,
      message: `Sumados, los ${limits.length} límites de este token permiten mover ${amount(total(limits))} sin propuesta; tu política fija un máximo de ${amount(max)}.`,
      evidence: [diff(`Suma de límites de ${token?.symbol ?? shortAddress(mint)}: ${after_}`)],
    });
  }
  return findings;
}

function describePermissions(permissions: MemberPermissions): string {
  const names = [
    permissions.initiate && "proponer",
    permissions.vote && "votar",
    permissions.execute && "ejecutar",
  ].filter(Boolean);
  return names.length === 0 ? "ninguno" : names.join(", ");
}

function membershipFinding(input: EvaluationInput, after: MultisigSnapshot): Finding | null {
  const beforeSet = new Set(input.before.members.map((m) => m.address));
  const afterSet = new Set(after.members.map((m) => m.address));
  const added = after.members.filter((m) => !beforeSet.has(m.address));
  const removed = input.before.members.filter((m) => !afterSet.has(m.address));
  const previous = new Map(input.before.members.map((m) => [m.address, describePermissions(m.permissions)]));
  const changed = after.members.filter((m) => {
    const was = previous.get(m.address);
    return was !== undefined && was !== describePermissions(m.permissions);
  });
  if (added.length === 0 && removed.length === 0 && changed.length === 0) return null;
  const changes = changed.map(
    (m) => `${shortAddress(m.address)}: ${previous.get(m.address)} → ${describePermissions(m.permissions)}`,
  );
  const parts: string[] = [];
  if (added.length) parts.push(`entran ${added.map((m) => shortAddress(m.address)).join(", ")}`);
  if (removed.length) parts.push(`salen ${removed.map((m) => shortAddress(m.address)).join(", ")}`);
  if (changes.length) parts.push(`cambian permisos de ${changes.join("; ")}`);
  return {
    ruleId: "member_changes",
    status: "review",
    capability: changed.length > 0 ? "Quién puede proponer, votar y ejecutar" : "Quién vota en el multisig",
    before: `${input.before.members.length} miembros`,
    after: `${after.members.length} miembros: ${parts.join("; ")}`,
    message:
      added.length === 0 && removed.length === 0
        ? "Cambian los permisos de un miembro y tu política aún no tiene una regla sobre eso."
        : "Cambian los votantes y tu política aún no tiene una regla sobre quién puede entrar.",
    evidence: [
      ...added.map((m) => decoded(`AddMember ${shortAddress(m.address)}`)),
      ...removed.map((m) => decoded(`RemoveMember ${shortAddress(m.address)}`)),
      ...changes.map((c) => diff(`Permisos de ${c}`)),
    ],
  };
}

export function aggregateVerdict(findings: Finding[]): Verdict {
  if (findings.some((f) => f.status === "violation")) return "POLICY_VIOLATION";
  if (findings.some((f) => f.status === "inconclusive")) return "INCONCLUSIVE";
  if (findings.some((f) => f.status === "review")) return "REVIEW_REQUIRED";
  return "PASS";
}

function summarize(verdict: Verdict, findings: Finding[]): string {
  const count = (s: Finding["status"]) => findings.filter((f) => f.status === s).length;
  switch (verdict) {
    case "POLICY_VIOLATION": {
      // Reglas distintas, no hallazgos: cuatro límites sin allowlist son una regla.
      const n = new Set(findings.filter((f) => f.status === "violation").map((f) => f.ruleId)).size;
      return `Incumple ${n} ${n === 1 ? "regla" : "reglas"} de tu política.`;
    }
    case "INCONCLUSIVE":
      return "No pudimos completar todas las comprobaciones necesarias.";
    case "REVIEW_REQUIRED": {
      const n = count("review");
      return `Hay ${n} ${n === 1 ? "capacidad" : "capacidades"} sin regla en tu política.`;
    }
    case "PASS":
      return "Cumple todas las comprobaciones solicitadas y soportadas.";
  }
}

/** Motor determinista: misma entrada, mismo informe. Sin IA en la decisión. */
export function evaluate(input: EvaluationInput): VerificationReport {
  const { after, unsupported } = applyConfigActions(input.before, input.actions);

  const findings: Finding[] = [
    thresholdFinding(input, after),
    timeLockFinding(input, after),
    configAuthorityFinding(input, after),
    ...spendingLimitFindings(input, after),
  ];
  const members = membershipFinding(input, after);
  if (members) findings.push(members);

  if (input.spendingLimitsUnknown) {
    findings.push({
      ruleId: "spending_limits",
      status: "inconclusive",
      capability: "Gastar sin propuesta (límites de gasto)",
      before: "Desconocido",
      after: "Desconocido",
      message: "No pudimos leer los límites de gasto que ya existen. Repite la verificación con otro RPC.",
      evidence: [],
    });
  }

  for (const description of unsupported) {
    findings.push({
      ruleId: "unsupported_instruction",
      status: "inconclusive",
      capability: "Instrucción no interpretada",
      before: "—",
      after: "—",
      message: `No sabemos interpretar esta instrucción: ${description}. Sin ella no podemos concluir.`,
      evidence: [],
    });
  }
  if (!input.stateCapture.consistent) {
    findings.push({
      ruleId: "state_consistency",
      status: "inconclusive",
      capability: "Estado leído",
      before: "—",
      after: "—",
      message: "Las cuentas se leyeron en contextos distintos. Repite la verificación.",
      evidence: [],
    });
  }

  const simLimitations: string[] = [];
  if (input.simulation) {
    const sim = input.simulation;
    let discarded = 0;
    for (const f of findings) {
      for (const e of sim.evidenceByRule[f.ruleId] ?? []) {
        // Un rechazo sin causa identificada no es evidencia.
        if (e.outcome === "rejected" && (!e.rejectionCause || e.rejectionCause === "sin identificar")) {
          discarded++;
          continue;
        }
        // La evidencia de un límite concreto va solo a su hallazgo.
        if (f.subject && !e.description.includes(shortAddress(f.subject))) continue;
        f.evidence.push(e);
      }
    }
    if (discarded > 0) {
      simLimitations.push(
        `${discarded} ${discarded === 1 ? "operación simulada se descartó" : "operaciones simuladas se descartaron"} porque su rechazo no tiene una causa identificada.`,
      );
    }
    const execution = (sim.evidenceByRule["state_consistency"] ?? [])[0];
    if (execution?.outcome === "rejected") {
      simLimitations.push(`La propuesta no pudo ejecutarse en el fork (${execution.rejectionCause ?? "causa sin identificar"}).`);
    }
    // La predicción y lo observado en el fork deben coincidir; si no, no concluimos.
    if (sim.executedHere) {
      const o = sim.observedAfter;
      const mismatches: string[] = [];
      if (o.threshold !== after.threshold) mismatches.push(`umbral ${after.threshold} previsto, ${o.threshold} observado`);
      if (o.timeLockSeconds !== after.timeLockSeconds) mismatches.push(`demora ${after.timeLockSeconds} s prevista, ${o.timeLockSeconds} s observada`);
      if (o.voters !== voters(after)) mismatches.push(`${voters(after)} votantes previstos, ${o.voters} observados`);
      if (mismatches.length > 0) {
        findings.push({
          ruleId: "state_consistency",
          status: "inconclusive",
          capability: "Predicción frente a simulación",
          before: "—",
          after: mismatches.join("; "),
          message: "La simulación no coincide con el estado que calculamos. No concluimos hasta entender la diferencia.",
          evidence: execution ? [execution] : [],
        });
      }
    }
  }

  const verdict = aggregateVerdict(findings);
  const hasSimulation = findings.some((f) => f.evidence.some((e) => e.simulated));

  const coverage: Coverage = {
    // Una regla con alguna parte no concluyente no se declara comprobada.
    checked: [...new Set(findings.map((f) => f.ruleId))].filter(
      (id) => !findings.some((f) => f.ruleId === id && f.status === "inconclusive"),
    ),
    unsupported,
    limitations: [
      hasSimulation
        ? "Las operaciones simuladas usan firmantes hipotéticos: prueban la capacidad, no que los titulares hayan aprobado."
        : "Conclusiones obtenidas al decodificar la propuesta y calcular el estado resultante. Aún no se ejecutaron operaciones simuladas.",
      "Solo cubre la configuración de Squads v4 y sus límites de gasto. No interpreta programas externos.",
      ...(input.extraLimitations ?? []),
      ...simLimitations,
    ],
  };

  return {
    id: input.reportId,
    subject: input.subject,
    policy: { policyId: input.policy.policyId, version: input.policy.version, name: input.policy.name },
    engineVersion: ENGINE_VERSION,
    stateCapture: input.stateCapture,
    verdict,
    summary: summarize(verdict, findings),
    findings,
    coverage,
    scenario: input.scenario,
    createdAt: input.createdAt,
  };
}

/** Respuesta MCP derivada del mismo informe que ve la web. */
export function toToolResult(report: VerificationReport) {
  return {
    report_id: report.id,
    verdict: report.verdict,
    summary: report.summary,
    // Reglas únicas: dos límites de gasto que incumplen son una sola regla.
    violated_rules: [...new Set(report.findings.filter((f) => f.status === "violation").map((f) => f.ruleId))],
    review_rules: [...new Set(report.findings.filter((f) => f.status === "review").map((f) => f.ruleId))],
    limitations: report.coverage.limitations,
  };
}
