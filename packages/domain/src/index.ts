// Tipos del producto. Viajan entre módulos como datos planos:
// direcciones en base58 (string), cantidades en unidades mínimas como string
// entero, nunca PublicKey, BN ni números decimales de JavaScript.

export type Address = string;
/** Entero no negativo en unidades mínimas del token, serializado como string. */
export type U64String = string;

export type Cluster = "devnet" | "mainnet-beta" | "localnet";

/** Estado del trabajo. Va separado del veredicto de seguridad. */
export type JobStatus = "pending" | "running" | "completed" | "failed";

/** Veredicto de seguridad del informe. */
export type Verdict =
  | "PASS"
  | "POLICY_VIOLATION"
  | "REVIEW_REQUIRED"
  | "INCONCLUSIVE";

export type FindingStatus = "pass" | "violation" | "review" | "inconclusive";

export interface MemberPermissions {
  initiate: boolean;
  vote: boolean;
  execute: boolean;
}

export interface MemberSnapshot {
  address: Address;
  permissions: MemberPermissions;
}

export type SpendingPeriod = "one_time" | "day" | "week" | "month";

export interface SpendingLimitSnapshot {
  address: Address;
  vaultIndex: number;
  mint: Address;
  /** Monto máximo por periodo, en unidades mínimas. */
  amount: U64String;
  /** Saldo sin gastar del periodo actual. Ausente en un límite que aún no se ha creado. */
  remainingAmount?: U64String;
  period: SpendingPeriod;
  /** Miembros que pueden usar el límite sin propuesta. */
  members: Address[];
  /** Destinos permitidos. Vacío significa cualquier destino. */
  destinations: Address[];
}

/** Configuración de un multisig de Squads v4 en un instante concreto. */
export interface MultisigSnapshot {
  address: Address;
  threshold: number;
  timeLockSeconds: number;
  /** null = multisig autónomo; los cambios pasan por config transactions. */
  configAuthority: Address | null;
  members: MemberSnapshot[];
  spendingLimits: SpendingLimitSnapshot[];
}

/** Acciones de configuración soportadas en el MVP (Squads v4). */
export type ConfigAction =
  | { kind: "AddMember"; member: MemberSnapshot }
  | { kind: "RemoveMember"; address: Address }
  | { kind: "ChangeThreshold"; newThreshold: number }
  | { kind: "SetTimeLock"; newTimeLockSeconds: number }
  | { kind: "AddSpendingLimit"; spendingLimit: SpendingLimitSnapshot }
  | { kind: "RemoveSpendingLimit"; address: Address }
  /** Instrucción que el motor no sabe interpretar. Siempre produce cobertura incompleta. */
  | { kind: "Unsupported"; description: string };

export interface SpendingLimitRules {
  /** Si es true, todo límite de gasto debe listar destinos. */
  requireDestinationAllowlist: boolean;
  /** Destinos aprobados por el equipo. */
  allowedDestinations: Address[];
  /** Monto máximo por periodo y por mint, en unidades mínimas. */
  maxAmountByMint: Record<Address, U64String>;
  /** Monto máximo que los límites de un mint pueden mover en 30 días, en unidades mínimas. */
  maxAmount30dByMint?: Record<Address, U64String>;
}

export interface PolicyRules {
  minThreshold: number;
  minTimeLockSeconds: number;
  /** Squads advierte que un timelock muy largo puede bloquear los fondos. */
  maxTimeLockSeconds: number;
  /** Llaves que pueden ser config_authority. Vacío = el multisig debe ser autónomo. */
  allowedConfigAuthorities: Address[];
  spendingLimits: SpendingLimitRules;
  /** Sin esta sección, todo pago pide revisión de una persona. */
  vaultTransactions?: VaultRules;
}

/** Reglas para lo que una transacción de bóveda hace con los fondos y las autoridades. */
export interface VaultRules {
  /** Wallets (no cuentas de token) a las que se puede pagar. */
  allowedDestinations: Address[];
  /** Máximo que puede salir en una sola propuesta, por mint, en unidades mínimas. */
  maxAmountByMint: Record<Address, string>;
}

export interface PolicyVersion {
  policyId: string;
  version: number;
  name: string;
  rules: PolicyRules;
}

/** Lo que hace cada instrucción de una transacción de bóveda, ya decodificada. */
export type VaultInstruction =
  | { kind: "SolTransfer"; from: Address; to: Address; lamports: string }
  | {
      kind: "TokenTransfer";
      source: Address;
      destination: Address;
      /** Dueño de la cuenta de destino; null si no se pudo leer. */
      destinationOwner: Address | null;
      mint: Address | null;
      amount: string;
    }
  | { kind: "TokenApprove"; source: Address; delegate: Address; mint: Address | null; amount: string }
  /** Cambia quién controla algo: una cuenta, una mint o un programa. */
  | { kind: "AuthorityChange"; target: Address; role: string; newAuthority: Address | null }
  | { kind: "ProgramUpgrade"; program: Address; buffer: Address }
  /** Cierra una cuenta y envía su saldo de SOL (también el SOL envuelto) al destino. */
  | { kind: "CloseAccount"; account: Address; destination: Address }
  /** Acción que siempre debe mirar una persona (crear oferta, quemar, congelar, nonces...). */
  | { kind: "Sensitive"; description: string }
  /** No mueve fondos ni cambia autoridades. */
  | { kind: "Benign"; description: string }
  | { kind: "Unsupported"; description: string };

export interface VaultPayload {
  vaultIndex: number;
  /** Dirección de la bóveda que firma. */
  vault: Address;
  instructions: VaultInstruction[];
}

export type EvidenceKind =
  | "decoded_instruction"
  | "state_diff"
  | "simulated_operation";

export interface Evidence {
  kind: EvidenceKind;
  description: string;
  /** true si sale de una simulación con firmantes hipotéticos. */
  simulated: boolean;
  /** Solo para operaciones simuladas. */
  outcome?: "accepted" | "rejected";
  /** Control que produjo el rechazo. Un rechazo sin causa identificada no cuenta como evidencia. */
  rejectionCause?: string;
}

export interface Finding {
  ruleId: string;
  status: FindingStatus;
  /** Capacidad en lenguaje de firmante. */
  capability: string;
  before: string;
  after: string;
  message: string;
  evidence: Evidence[];
  /** Cuenta concreta a la que se refiere el hallazgo (por ejemplo, un límite de gasto). */
  subject?: Address;
}

/** Resultado del worker de simulación (fork de Surfpool con llaves sustitutas). */
export interface SimulationResult {
  /** Evidencia de operaciones simuladas, por ruleId. */
  evidenceByRule: Record<string, Evidence[]>;
  /** Configuración leída del fork después de ejecutar la propuesta. */
  observedAfter: { threshold: number; timeLockSeconds: number; voters: number; configAuthority: Address | null };
  /** true si la propuesta se ejecutó en el fork; false si ya estaba ejecutada o no pudo ejecutarse. */
  executedHere: boolean;
}

export interface StateCapture {
  /** Slot del contexto de lectura, si se conoce. */
  slot: number | null;
  accounts: { address: Address; sha256: string | null }[];
  /** false si varias lecturas observaron contextos distintos. */
  consistent: boolean;
}

export interface ReportSubject {
  cluster: Cluster;
  multisig: Address;
  proposal: Address;
  transactionIndex: string;
  title: string;
}

export interface Coverage {
  checked: string[];
  unsupported: string[];
  limitations: string[];
}

export interface VerificationReport {
  id: string;
  subject: ReportSubject;
  policy: { policyId: string; version: number; name: string };
  engineVersion: string;
  stateCapture: StateCapture;
  verdict: Verdict;
  summary: string;
  findings: Finding[];
  coverage: Coverage;
  /** "demo" cuando el escenario es de demostración, no un caso real. */
  scenario: "demo" | "live";
  createdAt: string;
}

export const ENGINE_VERSION = "0.1.0-pre";

/** Idioma de los textos que se muestran a una persona. El español es el valor por defecto. */
export type Locale = "es" | "en";
