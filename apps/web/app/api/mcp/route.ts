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
import { demoPolicy, reevaluate, runVerification, VerificationInputError } from "@/lib/verify";
import { parseLocale, type Locale } from "@/lib/locale";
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

function server(orgId: string, locale: Locale) {
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  return createMcpHandler(
    (s) => {
      s.registerTool(
        "verify_proposal",
        {
          title: t("Verificar una propuesta de Squads", "Verify a Squads proposal"),
          description: t(
            "Lee de la red una propuesta de un multisig de Squads v4, de configuración o de bóveda (pagos, delegados, autoridades, actualizaciones de programas), y la compara con la política. Devuelve PASS, POLICY_VIOLATION, REVIEW_REQUIRED o INCONCLUSIVE con las reglas incumplidas. Con simulate=true además ejecuta los cambios de configuración en un fork de la red con firmantes de prueba (tarda hasta un minuto).",
            "Reads a Squads v4 multisig proposal from the network, a config or vault transaction (payments, delegates, authorities, program upgrades), and compares it with the policy. Returns PASS, POLICY_VIOLATION, REVIEW_REQUIRED or INCONCLUSIVE with the broken rules. With simulate=true it also executes config changes on a fork with test signers (takes up to a minute).",
          ),
          inputSchema: z.object({
            cluster: z.enum(["devnet", "mainnet-beta"]).describe(t("Red de Solana", "Solana network")),
            multisig_address: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).describe(t("Dirección base58 del multisig", "Base58 multisig address")),
            transaction_index: z.string().regex(/^\d{1,19}$/).describe(t("Índice de la transacción en el multisig", "Transaction index in the multisig")),
            simulate: z.boolean().optional().describe(t("Ejecutar también la propuesta en un fork de Surfpool", "Also execute the proposal on a Surfpool fork")),
          }),
        },
        async ({ cluster, multisig_address, transaction_index, simulate }) => {
          let verification;
          try {
            verification = await runVerification({ cluster, multisig: multisig_address, transactionIndex: transaction_index, locale });
          } catch (e) {
            if (e instanceof VerificationInputError) return toolError(e.message);
            console.error("mcp verify", e);
            return toolError(t("No pudimos leer la red. Reintenta en unos segundos.", "We could not read the network. Try again in a few seconds."));
          }
          let report = verification.report;
          let simulation: "not_requested" | "completed" | "unavailable" | "failed" = "not_requested";
          if (simulate) {
            if (!sandboxSimulationEnabled() || verification.capture.vault) {
              simulation = "unavailable";
            } else {
              try {
                const sim = await simulateInSandbox({ cluster, multisig: multisig_address, transactionIndex: transaction_index, locale });
                report = reevaluate(verification.input, sim);
                simulation = "completed";
              } catch (e) {
                console.error("mcp simulate", e);
                const why = e instanceof SimulationError ? e.message : t("El sandbox no respondió.", "The sandbox did not respond.");
                report = reevaluate(verification.input, null, `${t("La simulación no terminó", "The simulation did not finish")}: ${why}`);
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
          title: t("Obtener un informe guardado", "Get a saved report"),
          description: t("Devuelve un informe de AuthDiff ya guardado, por su verification_id. Solo funciona si el despliegue tiene persistencia configurada.", "Returns a saved AuthDiff report by its verification_id. Only works if the deployment has persistence configured."),
          inputSchema: z.object({ verification_id: z.string().uuid() }),
        },
        async ({ verification_id }) => {
          if (!admin()) {
            return toolError(t("Este despliegue no guarda informes. Usa verify_proposal: devuelve el informe completo en structuredContent.report.", "This deployment does not store reports. Use verify_proposal: it returns the full report in structuredContent.report."));
          }
          const loaded = await loadVerification(verification_id, orgId, reevaluate);
          if (!loaded) return toolError(t("No hay un informe con ese id para tu organización.", "There is no report with that id for your organisation."));
          return toolResponse(loaded.report, { verification_id, status: loaded.status });
        },
      );

      s.registerTool(
        "get_policy",
        {
          title: t("Ver la política que se aplica", "Show the applied policy"),
          description: t("Devuelve las reglas de la política con la que se evalúan las propuestas: umbral mínimo, rango de demora, límites de gasto y pagos desde la bóveda.", "Returns the policy rules used to evaluate proposals: minimum threshold, delay range, spending limits and vault payments."),
          inputSchema: z.object({}),
        },
        async () => {
          const policy = demoPolicy(locale);
          const p = { policy_id: policy.policyId, version: policy.version, name: policy.name, rules: policy.rules };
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
  return server(orgId, parseLocale(new URL(req.url).searchParams.get("lang")))(req);
}

export { handler as GET, handler as POST, handler as DELETE };
