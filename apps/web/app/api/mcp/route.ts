// Servidor MCP de AuthDiff. Devuelve el MISMO informe que ve la web: la
// respuesta corta sale de toToolResult(report) y el informe completo va en
// structuredContent. El motor es determinista; ningún modelo decide el veredicto.
import { randomUUID } from "node:crypto";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import type { VerificationReport } from "@authdiff/domain";
import { toToolResult } from "@authdiff/verification";
import { resolveOrganization } from "@/lib/auth";
import { admin, hashKey, loadVerification, saveVerification } from "@/lib/db";
import { DEMO_POLICY, reevaluate, runVerification, VerificationInputError } from "@/lib/verify";
import { sandboxSimulationEnabled, simulateInSandbox, SimulationError } from "@/lib/simulate-sandbox";

export const runtime = "nodejs";
export const maxDuration = 300;

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://authdiff.vercel.app";

function reportUrl(report: VerificationReport): string {
  const q = new URLSearchParams({ cluster: report.subject.cluster, multisig: report.subject.multisig, tx: report.subject.transactionIndex });
  return `${SITE}/verificar?${q}`;
}

function toolResponse(report: VerificationReport, extra: Record<string, unknown> = {}) {
  const short = { ...toToolResult(report), report_url: reportUrl(report), ...extra };
  return {
    content: [{ type: "text" as const, text: JSON.stringify(short, null, 2) }],
    structuredContent: { ...short, report },
  };
}

function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

function server(orgId: string) {
  return createMcpHandler(
    (s) => {
      s.registerTool(
        "verify_proposal",
        {
          title: "Verificar una propuesta de Squads",
          description:
            "Lee de la red una propuesta de un multisig de Squads v4, de configuración o de bóveda (pagos, delegados, autoridades, actualizaciones de programas), y la compara con la política. Devuelve PASS, POLICY_VIOLATION, REVIEW_REQUIRED o INCONCLUSIVE con las reglas incumplidas. Con simulate=true además ejecuta los cambios de configuración en un fork de la red con firmantes de prueba (tarda hasta un minuto).",
          inputSchema: z.object({
            cluster: z.enum(["devnet", "mainnet-beta"]).describe("Red de Solana"),
            multisig_address: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).describe("Dirección base58 del multisig"),
            transaction_index: z.string().regex(/^\d{1,19}$/).describe("Índice de la transacción en el multisig"),
            simulate: z.boolean().optional().describe("Ejecutar también la propuesta en un fork de Surfpool"),
          }),
        },
        async ({ cluster, multisig_address, transaction_index, simulate }) => {
          let verification;
          try {
            verification = await runVerification({ cluster, multisig: multisig_address, transactionIndex: transaction_index });
          } catch (e) {
            if (e instanceof VerificationInputError) return toolError(e.message);
            console.error("mcp verify", e);
            return toolError("No pudimos leer la red. Reintenta en unos segundos.");
          }
          let report = verification.report;
          let simulation: "not_requested" | "completed" | "unavailable" | "failed" = "not_requested";
          if (simulate) {
            if (!sandboxSimulationEnabled() || verification.capture.vault) {
              simulation = "unavailable";
            } else {
              try {
                const sim = await simulateInSandbox({ cluster, multisig: multisig_address, transactionIndex: transaction_index });
                report = reevaluate(verification.input, sim);
                simulation = "completed";
              } catch (e) {
                console.error("mcp simulate", e);
                const why = e instanceof SimulationError ? e.message : "El sandbox no respondió.";
                report = reevaluate(verification.input, null, `La simulación no terminó: ${why}`);
                simulation = "failed";
              }
            }
          }
          let verificationId: string | null = null;
          if (admin()) {
            try {
              verificationId = await saveVerification({
                orgId,
                idempotencyKey: `mcp-${randomUUID()}`,
                requestHash: hashKey(JSON.stringify({ cluster, multisig_address, transaction_index, simulate: !!simulate })),
                cluster,
                multisig: multisig_address,
                proposal: report.subject.proposal,
                checks: report.coverage.checked,
                report,
                evaluationInput: verification.input,
                transactionIndex: transaction_index,
              });
            } catch (e) {
              console.error("mcp persist", e);
            }
          }
          return toolResponse(report, { verification_id: verificationId, simulation });
        },
      );

      s.registerTool(
        "get_report",
        {
          title: "Obtener un informe guardado",
          description: "Devuelve un informe de AuthDiff ya guardado, por su verification_id. Solo funciona si el despliegue tiene persistencia configurada.",
          inputSchema: z.object({ verification_id: z.string().uuid() }),
        },
        async ({ verification_id }) => {
          if (!admin()) {
            return toolError("Este despliegue no guarda informes. Usa verify_proposal: devuelve el informe completo en structuredContent.report.");
          }
          const loaded = await loadVerification(verification_id, orgId, reevaluate);
          if (!loaded) return toolError("No hay un informe con ese id para tu organización.");
          return toolResponse(loaded.report, { verification_id, status: loaded.status });
        },
      );

      s.registerTool(
        "get_policy",
        {
          title: "Ver la política que se aplica",
          description: "Devuelve las reglas de la política con la que se evalúan las propuestas: umbral mínimo, rango de demora, límites de gasto y pagos desde la bóveda.",
          inputSchema: z.object({}),
        },
        async () => {
          const p = { policy_id: DEMO_POLICY.policyId, version: DEMO_POLICY.version, name: DEMO_POLICY.name, rules: DEMO_POLICY.rules };
          return { content: [{ type: "text" as const, text: JSON.stringify(p, null, 2) }], structuredContent: p };
        },
      );
    },
    { serverInfo: { name: "authdiff", version: "0.1.0" } },
  );
}

/** Autentica como la API v1: API key Bearer, o la organización de demo si AUTHDIFF_PUBLIC_DEMO=1. */
async function handler(req: Request): Promise<Response> {
  const orgId = await resolveOrganization(req);
  if (!orgId) {
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32001, message: "Falta una API key válida (Authorization: Bearer ...)." }, id: null },
      { status: 401 },
    );
  }
  return server(orgId)(req);
}

export { handler as GET, handler as POST, handler as DELETE };
