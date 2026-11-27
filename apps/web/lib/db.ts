// Persistencia en Supabase con la clave secreta (solo servidor). Si no está
// configurada, la app funciona igual sin guardar informes.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import type { VerificationReport } from "@authdiff/domain";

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
}): Promise<string | null> {
  const db = admin();
  if (!db) return null;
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
      status: "completed",
      stage: "done",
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
  return v.id as string;
}

export async function loadReport(verificationId: string, orgId: string): Promise<VerificationReport | null> {
  const db = admin();
  if (!db) return null;
  const { data } = await db
    .from("reports")
    .select("report")
    .eq("verification_id", verificationId)
    .eq("organization_id", orgId)
    .maybeSingle();
  return (data?.report as VerificationReport | undefined) ?? null;
}
