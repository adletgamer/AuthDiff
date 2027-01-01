import {
  ENGINE_VERSION,
  type Address,
  type ConfigAction,
  type Coverage,
  type Evidence,
  type Finding,
  type Locale,
  type MemberPermissions,
  type MultisigSnapshot,
  type PolicyVersion,
  type ReportSubject,
  type SimulationResult,
  type VaultPayload,
  type SpendingLimitSnapshot,
  type SpendingPeriod,
  type StateCapture,
  type Verdict,
  type VerificationReport,
} from "@authdiff/domain";
import { formatAmount, formatDelay, formatPeriod, shortAddress, translator } from "./format.ts";
import { vaultFindings } from "./vault.ts";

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
  /** Presente si la propuesta es una transacción de bóveda (pagos, autoridades, upgrades). */
  vault?: VaultPayload;
  /** Resultado del worker de simulación, si ya corrió. */
  simulation?: SimulationResult;
  /** true si no se pudieron leer los límites de gasto que ya existen: no se puede concluir sobre ellos. */
  spendingLimitsUnknown?: boolean;
  /** Límites de cobertura detectados al leer el estado (por ejemplo, límites de gasto no leídos). */
  extraLimitations?: string[];
  /** Idioma del informe. No cambia ningún veredicto. */
  locale?: Locale;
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
      case "AddSpendingLimit": {
        // Mismo PDA = misma cuenta: reemplaza (ocurre al releer una propuesta ya ejecutada)
        // y conserva el saldo, que la instrucción no conoce.
        const remainingAmount = after.spendingLimits.find((s) => s.address === action.spendingLimit.address)?.remainingAmount;
        after.spendingLimits = [
          ...after.spendingLimits.filter((s) => s.address !== action.spendingLimit.address),
          remainingAmount === undefined ? action.spendingLimit : { ...action.spendingLimit, remainingAmount },
        ];
        break;
      }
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

function firmas(n: number, locale?: Locale): string {
  const t = translator(locale);
  return n === 1 ? t("firma", "signature") : t("firmas", "signatures");
}

function voters(snapshot: MultisigSnapshot): number {
  return snapshot.members.filter((m) => m.permissions.vote).length;
}

function describeApproval(snapshot: MultisigSnapshot, locale?: Locale): string {
  const n = voters(snapshot);
  const delay = formatDelay(snapshot.timeLockSeconds, locale);
  return translator(locale)(
    `${snapshot.threshold} de ${n} ${firmas(n, locale)}, demora de ${delay}`,
    `${snapshot.threshold} of ${n} ${firmas(n, locale)}, ${delay} delay`,
  );
}

function decoded(description: string): Evidence {
  return { kind: "decoded_instruction", description, simulated: false };
}

function diff(description: string): Evidence {
  return { kind: "state_diff", description, simulated: false };
}

// Cuántas veces se puede gastar el monto completo en 30 días. Es una aproximación:
// según cuándo se reinicie el periodo puede caber un retiro más.
const DRAWS_IN_30_DAYS: Record<SpendingPeriod, bigint> = { one_time: 1n, day: 30n, week: 5n, month: 1n };

/** Lo que un límite permite mover ahora. El de un solo uso no se recarga: solo queda su saldo. */
function availableNow(limit: SpendingLimitSnapshot): bigint {
  return BigInt(limit.period === "one_time" ? (limit.remainingAmount ?? limit.amount) : limit.amount);
}

function availableIn30Days(limit: SpendingLimitSnapshot): bigint {
  return availableNow(limit) * DRAWS_IN_30_DAYS[limit.period];
}

function describeLimit(limit: SpendingLimitSnapshot, tokens: Record<Address, TokenInfo>, locale?: Locale): string {
  const t = translator(locale);
  const token = tokens[limit.mint];
  const format = (raw: string) =>
    token ? formatAmount(raw, token.decimals, token.symbol, locale) : t(`${raw} unidades de ${shortAddress(limit.mint)}`, `${raw} units of ${shortAddress(limit.mint)}`);
  const partlySpent = availableNow(limit) !== BigInt(limit.amount);
  const amount = partlySpent
    ? t(`${format(String(availableNow(limit)))} (saldo de ${format(limit.amount)})`, `${format(String(availableNow(limit)))} (left of ${format(limit.amount)})`)
    : format(limit.amount);
  const dest =
    limit.destinations.length === 0
      ? t("a cualquier destino", "to any destination")
      : t(
          `a ${limit.destinations.length} ${limit.destinations.length === 1 ? "destino" : "destinos"}`,
          `to ${limit.destinations.length} ${limit.destinations.length === 1 ? "destination" : "destinations"}`,
        );
  const who = limit.members.map(shortAddress).join(", ");
  const period = formatPeriod(limit.period, locale);
  return t(`${who} puede mover ${amount} ${period} ${dest}, sin propuesta`, `${who} can move ${amount} ${period} ${dest}, without a proposal`);
}

function thresholdFinding(input: EvaluationInput, after: MultisigSnapshot): Finding {
  const { before, policy, actions, locale } = input;
  const t = translator(locale);
  const min = policy.rules.minThreshold;
  const changed = actions.some((a) => a.kind === "ChangeThreshold" || a.kind === "AddMember" || a.kind === "RemoveMember");
  const evidence: Evidence[] = [];
  for (const a of actions) {
    if (a.kind === "ChangeThreshold") evidence.push(decoded(`ChangeThreshold: ${before.threshold} → ${a.newThreshold}`));
  }
  evidence.push(diff(t(
    `Umbral ${before.threshold} → ${after.threshold}; votantes ${voters(before)} → ${voters(after)}`,
    `Threshold ${before.threshold} → ${after.threshold}; voters ${voters(before)} → ${voters(after)}`,
  )));

  const base = {
    ruleId: "min_threshold",
    capability: t(
      "Aprobar y ejecutar propuestas (mover fondos de las bóvedas, cambiar la configuración)",
      "Approve and execute proposals (move vault funds, change settings)",
    ),
    before: describeApproval(before, locale),
    after: describeApproval(after, locale),
    evidence,
  };

  if (after.threshold > voters(after)) {
    return {
      ...base,
      status: "review",
      message: t(
        `El umbral (${after.threshold}) supera a los votantes (${voters(after)}). Squads debería rechazar el cambio; confírmalo en la simulación.`,
        `The threshold (${after.threshold}) is higher than the number of voters (${voters(after)}). Squads should reject the change; confirm it in the simulation.`,
      ),
    };
  }
  if (after.threshold < min) {
    return {
      ...base,
      status: "violation",
      message: changed
        ? t(`El umbral pasa a ${after.threshold} ${firmas(after.threshold)}; tu política exige al menos ${min}.`, `The threshold drops to ${after.threshold} ${firmas(after.threshold, locale)}; your policy requires at least ${min}.`)
        : t(`El umbral ya era de ${after.threshold} ${firmas(after.threshold)} y tu política exige al menos ${min}.`, `The threshold was already ${after.threshold} ${firmas(after.threshold, locale)} and your policy requires at least ${min}.`),
    };
  }
  return {
    ...base,
    status: "pass",
    message: t(`El umbral queda en ${after.threshold} ${firmas(after.threshold)}; tu política exige al menos ${min}.`, `The threshold stays at ${after.threshold} ${firmas(after.threshold, locale)}; your policy requires at least ${min}.`),
  };
}

function timeLockFinding(input: EvaluationInput, after: MultisigSnapshot): Finding {
  const { before, policy, actions, locale } = input;
  const t = translator(locale);
  const delay = (seconds: number) => formatDelay(seconds, locale);
  const { minTimeLockSeconds: min, maxTimeLockSeconds: max } = policy.rules;
  const evidence: Evidence[] = [];
  for (const a of actions) {
    if (a.kind === "SetTimeLock") {
      evidence.push(decoded(`SetTimeLock: ${before.timeLockSeconds} s → ${a.newTimeLockSeconds} s`));
    }
  }
  evidence.push(diff(t(`Demora ${before.timeLockSeconds} s → ${after.timeLockSeconds} s`, `Delay ${before.timeLockSeconds} s → ${after.timeLockSeconds} s`)));
  const base = {
    ruleId: "time_lock_range",
    capability: t("Tiempo para detectar y cancelar una propuesta aprobada", "Time to spot and cancel an approved proposal"),
    before: delay(before.timeLockSeconds),
    after: delay(after.timeLockSeconds),
    evidence,
  };
  if (after.timeLockSeconds < min) {
    return {
      ...base,
      status: "violation",
      message: t(`El multisig tendrá una demora configurada de ${delay(after.timeLockSeconds)}; tu política exige al menos ${delay(min)}.`, `The multisig will have a ${delay(after.timeLockSeconds)} delay; your policy requires at least ${delay(min)}.`),
    };
  }
  if (after.timeLockSeconds > max) {
    return {
      ...base,
      status: "violation",
      message: t(`La demora pasa a ${delay(after.timeLockSeconds)}; tu política permite como máximo ${delay(max)}, para no bloquear los fondos.`, `The delay becomes ${delay(after.timeLockSeconds)}; your policy allows at most ${delay(max)}, so funds do not get stuck.`),
    };
  }
  return { ...base, status: "pass", message: t(`La demora queda en ${delay(after.timeLockSeconds)}, dentro de tu política.`, `The delay stays at ${delay(after.timeLockSeconds)}, within your policy.`) };
}

function configAuthorityFinding(input: EvaluationInput, after: MultisigSnapshot): Finding {
  const allowed = input.policy.rules.allowedConfigAuthorities;
  const authority = after.configAuthority;
  const t = translator(input.locale);
  const describe = (a: Address | null) =>
    a === null ? t("Solo el propio multisig, con su umbral", "Only the multisig itself, with its threshold") : t(`La llave ${shortAddress(a)}, sola`, `Key ${shortAddress(a)}, alone`);
  const base = {
    ruleId: "config_authority",
    capability: t("Cambiar miembros, umbral y límites de gasto", "Change members, threshold and spending limits"),
    before: describe(input.before.configAuthority),
    after: describe(authority),
    evidence: [diff(`config_authority: ${input.before.configAuthority ?? t("ninguna", "none")} → ${authority ?? t("ninguna", "none")}`)],
  };
  if (authority === null || allowed.includes(authority)) {
    return { ...base, status: "pass", message: t("Ninguna llave no aprobada controla la configuración.", "No unapproved key controls the settings.") };
  }
  return {
    ...base,
    status: "violation",
    message: t(`La llave ${shortAddress(authority)} puede cambiar la configuración sin pasar por el umbral, y tu política no la aprueba.`, `Key ${shortAddress(authority)} can change the settings without reaching the threshold, and your policy does not approve it.`),
  };
}

function spendingLimitFindings(input: EvaluationInput, after: MultisigSnapshot): Finding[] {
  const rules = input.policy.rules.spendingLimits;
  const { locale } = input;
  const t = translator(locale);
  const capability = t("Gastar sin propuesta (límites de gasto)", "Spend without a proposal (spending limits)");
  const nobody = t("Nadie", "Nobody");
  const beforeAddrs = new Set(input.before.spendingLimits.map((s) => s.address));
  const findings: Finding[] = [];

  if (after.spendingLimits.length === 0) {
    // Sin haber leído los límites existentes no se puede afirmar que no quede ninguno.
    if (input.spendingLimitsUnknown) return [];
    return [
      {
        ruleId: "spending_limits",
        status: "pass",
        capability,
        before: input.before.spendingLimits.length === 0 ? nobody : t(`${input.before.spendingLimits.length} límites`, `${input.before.spendingLimits.length} limits`),
        after: nobody,
        message: t("No queda ningún límite de gasto activo.", "No spending limit remains active."),
        evidence: [diff(t("Sin límites de gasto después del cambio", "No spending limits after the change"))],
      },
    ];
  }

  for (const limit of after.spendingLimits) {
    const isNew = !beforeAddrs.has(limit.address);
    const evidence: Evidence[] = [];
    if (isNew) evidence.push(decoded(`AddSpendingLimit ${shortAddress(limit.address)}`));
    evidence.push(diff(describeLimit(limit, input.tokens, locale)));
    const base = {
      ruleId: "spending_limits",
      subject: limit.address,
      capability,
      before: isNew ? t("Nadie con este límite", "Nobody with this limit") : describeLimit(limit, input.tokens, locale),
      after: describeLimit(limit, input.tokens, locale),
      evidence,
    };

    const problems: string[] = [];
    if (rules.requireDestinationAllowlist && limit.destinations.length === 0) {
      problems.push(t("permite pagar a cualquier destino y tu política exige destinos aprobados", "allows paying any destination and your policy requires approved destinations"));
    }
    const unapproved = limit.destinations.filter((d) => !rules.allowedDestinations.includes(d));
    if (unapproved.length > 0) {
      problems.push(t(
        `incluye ${unapproved.length} ${unapproved.length === 1 ? "destino no aprobado" : "destinos no aprobados"}`,
        `includes ${unapproved.length} unapproved ${unapproved.length === 1 ? "destination" : "destinations"}`,
      ));
    }
    const max = rules.maxAmountByMint[limit.mint];
    if (max !== undefined && availableNow(limit) > BigInt(max)) {
      const token = input.tokens[limit.mint];
      const maxStr = token ? formatAmount(max, token.decimals, token.symbol, locale) : max;
      problems.push(t(`supera el máximo de ${maxStr} por periodo`, `exceeds the maximum of ${maxStr} per period`));
    }

    if (problems.length > 0) {
      findings.push({ ...base, status: "violation", message: t(`Este límite ${problems.join("; ")}.`, `This limit ${problems.join("; ")}.`) });
    } else if (max === undefined) {
      findings.push({
        ...base,
        status: "review",
        message: t("Tu política no fija un monto máximo para este token. Define una regla antes de aprobar.", "Your policy sets no maximum amount for this token. Define a rule before approving."),
      });
    } else {
      findings.push({ ...base, status: "pass", message: t("El límite respeta destinos y monto por periodo de tu política.", "The limit respects your policy on destinations and amount per period.") });
    }
  }
  findings.push(...spendingTotalFindings(input, after));
  return findings;
}

/**
 * Los máximos por token no pueden esquivarse repartiendo el monto en varios límites
 * (se suman, porque cada uno se usa sin esperar a los demás) ni recargándolo seguido
 * (tope a 30 días).
 */
function spendingTotalFindings(input: EvaluationInput, after: MultisigSnapshot): Finding[] {
  const rules = input.policy.rules.spendingLimits;
  const { locale } = input;
  const t = translator(locale);
  const sum = (list: SpendingLimitSnapshot[], of: (l: SpendingLimitSnapshot) => bigint) =>
    list.reduce((total, l) => total + of(l), 0n);
  const findings: Finding[] = [];

  for (const mint of new Set(after.spendingLimits.map((l) => l.mint))) {
    const max = rules.maxAmountByMint[mint];
    const max30d = rules.maxAmount30dByMint?.[mint];
    const limits = after.spendingLimits.filter((l) => l.mint === mint);
    const now = sum(limits, availableNow);
    const in30d = sum(limits, availableIn30Days);

    const token = input.tokens[mint];
    const amount = (raw: bigint | string) =>
      token ? formatAmount(String(raw), token.decimals, token.symbol, locale) : t(`${raw} unidades de ${shortAddress(mint)}`, `${raw} units of ${shortAddress(mint)}`);

    const problems: string[] = [];
    // Con un solo límite, el monto inmediato ya lo compara su propio hallazgo.
    if (max !== undefined && limits.length > 1 && now > BigInt(max)) {
      problems.push(t(`mover ${amount(now)} sin propuesta; tu política fija un máximo de ${amount(max)}`, `moving ${amount(now)} without a proposal; your policy sets a maximum of ${amount(max)}`));
    }
    if (max30d !== undefined && in30d > BigInt(max30d)) {
      problems.push(t(`mover ${amount(in30d)} en 30 días; tu política fija un máximo de ${amount(max30d)}`, `moving ${amount(in30d)} in 30 days; your policy sets a maximum of ${amount(max30d)}`));
    }
    if (problems.length === 0) continue;

    const earlier = input.before.spendingLimits.filter((l) => l.mint === mint);
    const exposure = (list: SpendingLimitSnapshot[]) =>
      t(`${amount(sum(list, availableNow))} ahora, ${amount(sum(list, availableIn30Days))} en 30 días`, `${amount(sum(list, availableNow))} now, ${amount(sum(list, availableIn30Days))} in 30 days`);
    const subject = limits.length === 1
      ? t("Este límite permite", "This limit allows")
      : t(`Sumados, los ${limits.length} límites de este token permiten`, `Together, the ${limits.length} limits for this token allow`);
    findings.push({
      ruleId: "spending_limits",
      subject: mint,
      status: "violation",
      capability: t("Total que se puede gastar sin propuesta, por token", "Total spendable without a proposal, per token"),
      before: earlier.length === 0 ? t("Nada", "Nothing") : exposure(earlier),
      after: exposure(limits),
      message: `${subject} ${problems.join(t(". También ", ". Also "))}.`,
      evidence: [diff(t(`Límites de ${token?.symbol ?? shortAddress(mint)} (${limits.length}): ${exposure(limits)}`, `${token?.symbol ?? shortAddress(mint)} limits (${limits.length}): ${exposure(limits)}`))],
    });
  }
  return findings;
}

function describePermissions(permissions: MemberPermissions, locale?: Locale): string {
  const t = translator(locale);
  const names = [
    permissions.initiate && t("proponer", "propose"),
    permissions.vote && t("votar", "vote"),
    permissions.execute && t("ejecutar", "execute"),
  ].filter(Boolean);
  return names.length === 0 ? t("ninguno", "none") : names.join(", ");
}

function membershipFinding(input: EvaluationInput, after: MultisigSnapshot): Finding | null {
  const { locale } = input;
  const t = translator(locale);
  const beforeSet = new Set(input.before.members.map((m) => m.address));
  const afterSet = new Set(after.members.map((m) => m.address));
  const added = after.members.filter((m) => !beforeSet.has(m.address));
  const removed = input.before.members.filter((m) => !afterSet.has(m.address));
  const previous = new Map(input.before.members.map((m) => [m.address, describePermissions(m.permissions, locale)]));
  const changed = after.members.filter((m) => {
    const was = previous.get(m.address);
    return was !== undefined && was !== describePermissions(m.permissions, locale);
  });
  if (added.length === 0 && removed.length === 0 && changed.length === 0) return null;
  const changes = changed.map(
    (m) => `${shortAddress(m.address)}: ${previous.get(m.address)} → ${describePermissions(m.permissions, locale)}`,
  );
  const parts: string[] = [];
  const addresses = (list: typeof added) => list.map((m) => shortAddress(m.address)).join(", ");
  if (added.length) parts.push(t(`entran ${addresses(added)}`, `joining: ${addresses(added)}`));
  if (removed.length) parts.push(t(`salen ${addresses(removed)}`, `leaving: ${addresses(removed)}`));
  if (changes.length) parts.push(t(`cambian permisos de ${changes.join("; ")}`, `permissions change for ${changes.join("; ")}`));
  return {
    ruleId: "member_changes",
    status: "review",
    capability: changed.length > 0 ? t("Quién puede proponer, votar y ejecutar", "Who can propose, vote and execute") : t("Quién vota en el multisig", "Who votes in the multisig"),
    before: t(`${input.before.members.length} miembros`, `${input.before.members.length} members`),
    after: t(`${after.members.length} miembros: ${parts.join("; ")}`, `${after.members.length} members: ${parts.join("; ")}`),
    message:
      added.length === 0 && removed.length === 0
        ? t("Cambian los permisos de un miembro y tu política aún no tiene una regla sobre eso.", "A member's permissions change and your policy has no rule about that yet.")
        : t("Cambian los votantes y tu política aún no tiene una regla sobre quién puede entrar.", "The voters change and your policy has no rule yet about who can join."),
    evidence: [
      ...added.map((m) => decoded(`AddMember ${shortAddress(m.address)}`)),
      ...removed.map((m) => decoded(`RemoveMember ${shortAddress(m.address)}`)),
      ...changes.map((c) => diff(t(`Permisos de ${c}`, `Permissions of ${c}`))),
    ],
  };
}

export function aggregateVerdict(findings: Finding[]): Verdict {
  if (findings.some((f) => f.status === "violation")) return "POLICY_VIOLATION";
  if (findings.some((f) => f.status === "inconclusive")) return "INCONCLUSIVE";
  if (findings.some((f) => f.status === "review")) return "REVIEW_REQUIRED";
  return "PASS";
}

function summarize(verdict: Verdict, findings: Finding[], vault: boolean, locale?: Locale): string {
  const t = translator(locale);
  const count = (s: Finding["status"]) => findings.filter((f) => f.status === s).length;
  switch (verdict) {
    case "POLICY_VIOLATION": {
      // Reglas distintas, no hallazgos: cuatro límites sin allowlist son una regla.
      const n = new Set(findings.filter((f) => f.status === "violation").map((f) => f.ruleId)).size;
      return t(`Incumple ${n} ${n === 1 ? "regla" : "reglas"} de tu política.`, `Breaks ${n} ${n === 1 ? "rule" : "rules"} in your policy.`);
    }
    case "INCONCLUSIVE":
      return t("No pudimos completar todas las comprobaciones necesarias.", "We could not complete all the required checks.");
    case "REVIEW_REQUIRED": {
      const n = count("review");
      if (vault) return n === 1 ? t("Hay 1 punto que una persona debe revisar.", "A person needs to review 1 item.") : t(`Hay ${n} puntos que una persona debe revisar.`, `A person needs to review ${n} items.`);
      return t(`Hay ${n} ${n === 1 ? "capacidad" : "capacidades"} sin regla en tu política.`, `${n} ${n === 1 ? "capability has" : "capabilities have"} no rule in your policy.`);
    }
    case "PASS":
      return t("Cumple todas las comprobaciones solicitadas y soportadas.", "Passes all requested and supported checks.");
  }
}

/** Motor determinista: misma entrada, mismo informe. Sin IA en la decisión. */
export function evaluate(input: EvaluationInput): VerificationReport {
  const { locale } = input;
  const t = translator(locale);
  const { after, unsupported } = applyConfigActions(input.before, input.actions);

  const findings: Finding[] = [
    thresholdFinding(input, after),
    timeLockFinding(input, after),
    configAuthorityFinding(input, after),
    ...spendingLimitFindings(input, after),
  ];
  const members = membershipFinding(input, after);
  if (members) findings.push(members);
  if (input.vault) {
    findings.push(...vaultFindings(input.vault, input.policy.rules.vaultTransactions, input.tokens, locale));
    unsupported.push(...input.vault.instructions.flatMap((i) => (i.kind === "Unsupported" ? [i.description] : [])));
  }

  if (input.spendingLimitsUnknown) {
    findings.push({
      ruleId: "spending_limits",
      status: "inconclusive",
      capability: t("Gastar sin propuesta (límites de gasto)", "Spend without a proposal (spending limits)"),
      before: t("Desconocido", "Unknown"),
      after: t("Desconocido", "Unknown"),
      message: t("No pudimos leer los límites de gasto que ya existen. Repite la verificación con otro RPC.", "We could not read the existing spending limits. Run the check again with another RPC."),
      evidence: [],
    });
  }

  for (const description of unsupported) {
    findings.push({
      ruleId: "unsupported_instruction",
      status: "inconclusive",
      capability: t("Instrucción no interpretada", "Instruction not interpreted"),
      before: "—",
      after: "—",
      message: t(`No sabemos interpretar esta instrucción: ${description}. Sin ella no podemos concluir.`, `We cannot interpret this instruction: ${description}. Without it we cannot conclude.`),
      evidence: [],
    });
  }
  if (!input.stateCapture.consistent) {
    findings.push({
      ruleId: "state_consistency",
      status: "inconclusive",
      capability: t("Estado leído", "State read"),
      before: "—",
      after: "—",
      message: t("Las cuentas se leyeron en contextos distintos. Repite la verificación.", "The accounts were read in different contexts. Run the check again."),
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
        t(
          `${discarded} ${discarded === 1 ? "operación simulada se descartó" : "operaciones simuladas se descartaron"} porque su rechazo no tiene una causa identificada.`,
          `${discarded} simulated ${discarded === 1 ? "operation was" : "operations were"} discarded because the rejection has no identified cause.`,
        ),
      );
    }
    const execution = (sim.evidenceByRule["state_consistency"] ?? [])[0];
    if (execution?.outcome === "rejected") {
      const cause = execution.rejectionCause ?? t("causa sin identificar", "unidentified cause");
      simLimitations.push(t(`La propuesta no pudo ejecutarse en el fork (${cause}).`, `The proposal could not be executed on the fork (${cause}).`));
    }
    // La predicción y lo observado en el fork deben coincidir; si no, no concluimos.
    if (sim.executedHere) {
      const o = sim.observedAfter;
      const mismatches: string[] = [];
      if (o.threshold !== after.threshold) mismatches.push(t(`umbral ${after.threshold} previsto, ${o.threshold} observado`, `threshold ${after.threshold} expected, ${o.threshold} observed`));
      if (o.timeLockSeconds !== after.timeLockSeconds) mismatches.push(t(`demora ${after.timeLockSeconds} s prevista, ${o.timeLockSeconds} s observada`, `delay ${after.timeLockSeconds} s expected, ${o.timeLockSeconds} s observed`));
      if (o.voters !== voters(after)) mismatches.push(t(`${voters(after)} votantes previstos, ${o.voters} observados`, `${voters(after)} voters expected, ${o.voters} observed`));
      if (mismatches.length > 0) {
        findings.push({
          ruleId: "state_consistency",
          status: "inconclusive",
          capability: t("Predicción frente a simulación", "Prediction versus simulation"),
          before: "—",
          after: mismatches.join("; "),
          message: t("La simulación no coincide con el estado que calculamos. No concluimos hasta entender la diferencia.", "The simulation does not match the state we computed. We do not conclude until the difference is understood."),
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
        ? t("Las operaciones simuladas usan firmantes hipotéticos: prueban la capacidad, no que los titulares hayan aprobado.", "Simulated operations use hypothetical signers: they prove the capability, not that the key holders approved.")
        : t("Conclusiones obtenidas al decodificar la propuesta y calcular el estado resultante. Aún no se ejecutaron operaciones simuladas.", "Conclusions come from decoding the proposal and computing the resulting state. No operations have been simulated yet."),
      ...(input.vault
        ? [
            t("En la transacción de bóveda interpreta transferencias de SOL y tokens, delegaciones, cambios de autoridad, cierres de cuentas y actualizaciones de programas. Cualquier otro programa queda sin concluir.", "In vault transactions it interprets SOL and token transfers, delegations, authority changes, account closures and program upgrades. Any other program is left inconclusive."),
            t("Lee las instrucciones, no las ejecuta: no ve lo que un programa hace por dentro.", "It reads the instructions, it does not run them: it cannot see what a program does internally."),
            t("No puede saber si la transacción que firme cada miembro usa un durable nonce: compruébenlo en la wallet al firmar.", "It cannot know whether the transaction each member signs uses a durable nonce: check it in the wallet when signing."),
          ]
        : [t("Solo cubre la configuración de Squads v4 y sus límites de gasto. No interpreta programas externos.", "Covers only Squads v4 settings and their spending limits. It does not interpret external programs.")]),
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
    summary: summarize(verdict, findings, !!input.vault, locale),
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
