import { NextResponse, type NextRequest } from "next/server";
import { CreateVerificationRequest } from "@authdiff/api-contracts";
import { runVerification, VerificationInputError } from "@/lib/verify";
import { findByIdempotencyKey, hashKey, saveVerification, simulationEnabled } from "@/lib/db";
import { resolveOrganization } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

function problem(status: number, title: string, detail?: string) {
  return NextResponse.json({ title, detail }, { status });
}

/** POST /api/v1/verifications — verifica una config transaction de Squads v4. */
export async function POST(req: NextRequest) {
  const orgId = await resolveOrganization(req);
  if (!orgId) return problem(401, "Falta una API key válida", "Envía Authorization: Bearer <api key>.");

  const idempotencyKey = req.headers.get("idempotency-key");
  if (!idempotencyKey || idempotencyKey.length > 200) {
    return problem(400, "Falta la cabecera Idempotency-Key");
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return problem(400, "El cuerpo no es JSON válido");
  }
  const parsed = CreateVerificationRequest.safeParse(body);
  if (!parsed.success) {
    return problem(422, "Solicitud inválida", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  const input = parsed.data;
  const requestHash = hashKey(JSON.stringify(input));

  const previous = await findByIdempotencyKey(orgId, idempotencyKey);
  if (previous) {
    if (previous.request_hash !== requestHash) {
      return problem(409, "La clave de idempotencia ya se usó con otro contenido");
    }
    return NextResponse.json({ verificationId: previous.id, report: previous.reports?.report ?? null });
  }

  try {
    const { report, capture, input: evaluationInput } = await runVerification({
      cluster: input.cluster,
      multisig: input.multisigAddress,
      transactionIndex: input.transactionIndex,
    });
    const verificationId = await saveVerification({
      orgId,
      idempotencyKey,
      requestHash,
      cluster: input.cluster,
      multisig: input.multisigAddress,
      proposal: capture.proposalAddress,
      checks: input.checks ?? report.coverage.checked,
      report,
      evaluationInput,
      transactionIndex: input.transactionIndex,
    });
    const simulating = verificationId !== null && simulationEnabled() && !capture.vault;
    return NextResponse.json(
      {
        verificationId: verificationId ?? report.id,
        // "simulating": el informe ya es válido por decodificación; la versión con
        // operaciones simuladas llega en GET .../report cuando el worker termina.
        status: simulating ? "simulating" : "completed",
        persisted: verificationId !== null,
        report,
      },
      { status: 201 },
    );
  } catch (e) {
    if (e instanceof VerificationInputError) return problem(422, "No se pudo verificar", e.message);
    console.error("verification failed", e);
    return problem(502, "Error al leer la red", "El RPC no respondió como se esperaba. Reintenta con la misma Idempotency-Key.");
  }
}
