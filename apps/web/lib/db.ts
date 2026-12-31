// Persistencia en Supabase con la clave secreta (solo servidor). Si no está
// configurada, la app funciona igual sin guardar informes.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import type { SimulationResult, VerificationReport } from "@authdiff/domain";
import type { EvaluationInput } from "@authdiff/verification";

export const DEMO_ORG_ID = "00000000-0000-4000-8000-000000000001";
export const DEMO_POLICY_VERSION_ID = "00000000-0000-4000-8000-0000000000b2";

let client: SupabaseClient | null | undefined;

export function admin(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  client = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  return client;
}

export function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Devuelve la organización de una API key, o null si no existe o está revocada. */
export async function organizationForApiKey(apiKey: string): Promise<string | null> {
  const db = admin();
  if (!db) return null;
  const { data } = await db
    .from("api_keys")
    .select("organization_id, revoked_at")
    .eq("key_hash", hashKey(apiKey))
    .maybeSingle();
  return data && !data.revoked_at ? (data.organization_id as string) : null;
}

export interface StoredVerification {
  verificationId: string;
  report: VerificationReport;
}

/** Busca un trabajo previo con la misma clave de idempotencia. */
export async function findByIdempotencyKey(orgId: string, key: string) {
  const db = admin();
  if (!db) return null;
  const { data } = await db
    .from("verifications")
    .select("id, request_hash, reports(report)")
    .eq("organization_id", orgId)
    .eq("idempotency_key", key)
    .maybeSingle();
  return data as { id: string; request_hash: string; reports: { report: VerificationReport } | null } | null;
}

export async function saveVerification(params: {
  orgId: string;
  idempotencyKey: string;
  requestHash: string;
  cluster: string;
  multisig: string;
  proposal: string;
  checks: string[];
  report: VerificationReport;
  evaluationInput: EvaluationInput;
  transactionIndex: string;
}): Promise<string | null> {
  const db = admin();
  if (!db) return null;
  // El worker solo sabe simular cambios de configuración.
  const simulate = simulationEnabled() && !params.evaluationInput.vault;
  const { data: v, error } = await db
    .from("verifications")
    .insert({
      organization_id: params.orgId,
      idempotency_key: params.idempotencyKey,
      request_hash: params.requestHash,
      cluster: params.cluster,
      multisig_address: params.multisig,
      proposal_address: params.proposal,
      policy_version_id: DEMO_POLICY_VERSION_ID,
      checks: params.checks,
      evaluation_input: params.evaluationInput,
      status: simulate ? "running" : "completed",
      stage: simulate ? "simulating" : "done",
    })
    .select("id")
    .single();
  if (error || !v) throw new Error(`No se pudo guardar la verificación: ${error?.message}`);
  const { error: rErr } = await db.from("reports").insert({
    verification_id: v.id,
    organization_id: params.orgId,
    verdict: params.report.verdict,
    engine_version: params.report.engineVersion,
    report: params.report,
  });
  if (rErr) throw new Error(`No se pudo guardar el informe: ${rErr.message}`);
  if (simulate) {
    const { error: jErr } = await db.from("simulation_jobs").insert({
      verification_id: v.id,
      organization_id: params.orgId,
      cluster: params.cluster,
      multisig_address: params.multisig,
      transaction_index: params.transactionIndex,
    });
    if (jErr) throw new Error(`No se pudo encolar la simulación: ${jErr.message}`);
  }
  return v.id as string;
}

/** Encolar simulaciones solo cuando hay un worker corriendo (AUTHDIFF_SIMULATION=1). */
export function simulationEnabled(): boolean {
  return process.env.AUTHDIFF_SIMULATION === "1";
}

export interface LoadedVerification {
  status: "running" | "completed" | "failed" | "pending";
  report: VerificationReport;
}

/**
 * Carga el informe de una organización. Si el worker ya terminó, re-evalúa la
 * entrada guardada con su resultado y guarda el informe final una sola vez.
 */
export async function loadVerification(
  verificationId: string,
  orgId: string,
  reevaluate: (input: EvaluationInput, sim: SimulationResult | null, failure?: string) => VerificationReport,
): Promise<LoadedVerification | null> {
  const db = admin();
  if (!db) return null;
  const { data: v } = await db
    .from("verifications")
    .select("id, status, evaluation_input, reports(report), simulation_jobs(status, result, error)")
    .eq("id", verificationId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (!v) return null;
  const row = v as unknown as {
    status: LoadedVerification["status"];
    evaluation_input: EvaluationInput | null;
    reports: { report: VerificationReport } | null;
    simulation_jobs: { status: string; result: SimulationResult | null; error: string | null } | null;
  };
  const current = row.reports?.report;
  if (!current) return null;
  const job = row.simulation_jobs;
  if (row.status !== "running" || !job || !row.evaluation_input || (job.status !== "done" && job.status !== "failed")) {
    return { status: row.status, report: current };
  }
  const final =
    job.status === "done"
      ? reevaluate(row.evaluation_input, job.result)
      : reevaluate(row.evaluation_input, null, `La simulación no terminó: ${job.error ?? "error del worker"}. El informe se basa solo en la decodificación.`);
  await db.from("reports").update({ report: final, verdict: final.verdict }).eq("verification_id", verificationId);
  // Solo el primero en llegar pasa de running a completed.
  await db.from("verifications").update({ status: "completed", stage: "done" }).eq("id", verificationId).eq("status", "running");
  return { status: "completed", report: final };
}
