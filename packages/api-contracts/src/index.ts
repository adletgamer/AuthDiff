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
]);

/** POST /v1/verifications — requiere la cabecera Idempotency-Key. */
export const CreateVerificationRequest = z.object({
  cluster: ClusterSchema,
  multisigAddress: base58,
  /** Índice de la config transaction de Squads, como entero en string. */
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

export const ENDPOINTS = {
  createVerification: "POST /v1/verifications",
  getVerification: "GET /v1/verifications/{id}",
  getReport: "GET /v1/verifications/{id}/report",
  revalidate: "POST /v1/verifications/{id}/revalidations",
  createPolicy: "POST /v1/policies",
  publishPolicyVersion: "POST /v1/policies/{id}/versions",
  capabilities: "GET /v1/capabilities",
  mcp: "/mcp",
} as const;
