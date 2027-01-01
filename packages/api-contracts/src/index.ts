// Contratos de la API v1. Son de diseño: los endpoints todavía no existen.
// La organización sale de la identidad autenticada, nunca del cuerpo.
import { z } from "zod";

const base58 = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Dirección base58 inválida");

/** El cliente elige un entorno permitido; nunca envía una URL RPC. */
export const ClusterSchema = z.enum(["devnet", "mainnet-beta"]);

export const CheckSchema = z.enum([
  "min_threshold",
  "time_lock_range",
  "config_authority",
  "spending_limits",
  "member_changes",
  "vault_transfer",
  "vault_amount",
  "vault_delegate",
  "vault_authority",
  "vault_upgrade",
  "vault_close",
  "vault_sensitive",
]);

/** POST /v1/verifications — requiere la cabecera Idempotency-Key. */
export const CreateVerificationRequest = z.object({
  cluster: ClusterSchema,
  multisigAddress: base58,
  /** Índice de la transacción de Squads (configuración o bóveda), como entero en string. */
  transactionIndex: z.string().regex(/^\d{1,19}$/, "Índice inválido"),
  policyVersionId: z.string().min(1).optional(),
  checks: z.array(CheckSchema).min(1).optional(),
});
export type CreateVerificationRequest = z.infer<typeof CreateVerificationRequest>;

export const JobStatusSchema = z.enum(["pending", "running", "completed", "failed"]);

/** 202 Accepted */
export const CreateVerificationResponse = z.object({
  verificationId: z.string(),
  status: JobStatusSchema,
});

/** GET /v1/verifications/{id} — el estado del trabajo va separado del veredicto. */
export const VerificationStatusResponse = z.object({
  verificationId: z.string(),
  status: JobStatusSchema,
  stage: z.enum(["queued", "reading_state", "simulating", "evaluating", "done"]),
  error: z.string().nullable(),
  reportId: z.string().nullable(),
});

export const VerdictSchema = z.enum(["PASS", "POLICY_VIOLATION", "REVIEW_REQUIRED", "INCONCLUSIVE"]);

/**
 * Salida del worker de simulación. Llega desde fuera del proceso de la web
 * (sandbox o worker persistente): se valida antes de que toque el motor.
 */
const Base58 = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
export const SimulatedEvidenceSchema = z.object({
  kind: z.literal("simulated_operation"),
  simulated: z.literal(true),
  description: z.string().min(1).max(400),
  outcome: z.enum(["accepted", "rejected"]),
  rejectionCause: z.string().min(1).max(80).optional(),
});
export const SimulationResultSchema = z.object({
  executedHere: z.boolean(),
  evidenceByRule: z.partialRecord(
    z.enum(["min_threshold", "time_lock_range", "spending_limits", "state_consistency", "config_authority", "member_changes"]),
    z.array(SimulatedEvidenceSchema).max(50),
  ),
  observedAfter: z.object({
    threshold: z.number().int().min(0).max(65535),
    timeLockSeconds: z.number().int().min(0),
    voters: z.number().int().min(0).max(65535),
    configAuthority: Base58.nullable(),
  }),
});
export type SimulationResultInput = z.infer<typeof SimulationResultSchema>;

/** Rechazo firmado por un miembro: solo devnet en esta versión. */
export const PrepareRejectRequest = z.object({
  cluster: z.literal("devnet"),
  multisigAddress: Base58,
  transactionIndex: z.string().regex(/^\d{1,19}$/),
  member: Base58,
  reportId: z.string().max(64).optional(),
});

export const ENDPOINTS = {
  createVerification: "POST /v1/verifications",
  prepareReject: "POST /v1/rejections",
  getVerification: "GET /v1/verifications/{id}",
  getReport: "GET /v1/verifications/{id}/report",
  revalidate: "POST /v1/verifications/{id}/revalidations",
  createPolicy: "POST /v1/policies",
  publishPolicyVersion: "POST /v1/policies/{id}/versions",
  capabilities: "GET /v1/capabilities",
  mcp: "/api/mcp",
} as const;
