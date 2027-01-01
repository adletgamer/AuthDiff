// Servicio de verificación compartido por la página, la API y el MCP: captura
// real del estado + motor de reglas. La simulación en fork se suma con reevaluate().
import { Connection } from "@solana/web3.js";
import { randomUUID } from "node:crypto";
import type { Cluster, Locale, PolicyVersion, SimulationResult, VerificationReport } from "@authdiff/domain";
import { evaluate, POLICY, TOKENS, type EvaluationInput } from "@authdiff/verification";
import {
  captureProposal,
  UnsupportedTransactionError,
  NATIVE_SOL_MINT,
  readMintDecimals,
  ProposalNotFoundError,
  type CapturedProposal,
} from "@authdiff/squads-adapter";

export type SupportedCluster = Extract<Cluster, "devnet" | "mainnet-beta">;

export const RPC: Record<SupportedCluster, string> = {
  devnet: process.env.SOLANA_RPC_DEVNET ?? "https://api.devnet.solana.com",
  "mainnet-beta": process.env.SOLANA_RPC_MAINNET ?? "https://api.mainnet-beta.solana.com",
};

/** Política por defecto mientras no hay organizaciones con políticas propias en la UI. */
export const DEMO_POLICY: PolicyVersion = { ...POLICY, name: "Política de demostración del Security Council" };

export function demoPolicy(locale: Locale = "es"): PolicyVersion {
  return locale === "en" ? { ...DEMO_POLICY, name: "Security Council demo policy" } : DEMO_POLICY;
}

export class VerificationInputError extends Error {}

export interface VerificationResult {
  report: VerificationReport;
  capture: CapturedProposal;
  /** Entrada exacta del motor: se guarda para re-evaluar con la simulación. */
  input: EvaluationInput;
}

/** Re-evalúa la misma entrada con el resultado del worker. Determinista. */
export function reevaluate(input: EvaluationInput, simulation: SimulationResult | null, failure?: string): VerificationReport {
  return evaluate({
    ...input,
    ...(simulation ? { simulation } : {}),
    extraLimitations: [...(input.extraLimitations ?? []), ...(failure ? [failure] : [])],
  });
}

export async function runVerification(params: {
  cluster: SupportedCluster;
  multisig: string;
  transactionIndex: string;
  policy?: PolicyVersion;
  locale?: Locale;
}): Promise<VerificationResult> {
  const { locale = "es" } = params;
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  if (!/^\d{1,19}$/.test(params.transactionIndex)) {
    throw new VerificationInputError(t("El índice de transacción debe ser un número entero.", "The transaction index must be a whole number."));
  }
  const conn = new Connection(RPC[params.cluster], "confirmed");
  let capture: CapturedProposal;
  try {
    capture = await captureProposal(conn, {
      cluster: params.cluster,
      multisig: params.multisig,
      transactionIndex: params.transactionIndex,
    }, locale);
  } catch (e) {
    if (e instanceof ProposalNotFoundError || e instanceof UnsupportedTransactionError) {
      throw new VerificationInputError(e.message);
    }
    if (e instanceof Error && /Invalid public key|Non-base58/i.test(e.message)) {
      throw new VerificationInputError(t("La dirección del multisig no es válida.", "The multisig address is not valid."));
    }
    throw e;
  }

  const extraLimitations: string[] = [];
  if (!capture.spendingLimitsRead) {
    extraLimitations.push(t("El RPC no permitió leer los límites de gasto existentes; solo se evaluaron los que crea esta propuesta.", "The RPC did not allow reading existing spending limits; only those created by this proposal were evaluated."));
  }
  if (capture.proposalStatus !== "Active" && capture.proposalStatus !== "Draft") {
    extraLimitations.push(t(`La propuesta está en estado ${capture.proposalStatus}; el informe describe el cambio, no si aún puede ejecutarse.`, `The proposal is ${capture.proposalStatus}; the report describes the change, not whether it can still be executed.`));
  }

  const mints = [
    ...capture.before.spendingLimits.map((l) => l.mint),
    ...capture.actions.flatMap((a) => (a.kind === "AddSpendingLimit" ? [a.spendingLimit.mint] : [])),
    ...(capture.vault?.instructions.flatMap((i) =>
      i.kind === "TokenTransfer" || i.kind === "TokenApprove" ? (i.mint && i.mint !== NATIVE_SOL_MINT ? [i.mint] : []) : [],
    ) ?? []),
  ];
  if (capture.vault) {
    extraLimitations.push(t("Los dueños de las cuentas de destino se leyeron al verificar, aparte de la propuesta.", "Destination account owners were read at verification time, separately from the proposal."));
  }
  const tokens = { ...(await readMintDecimals(conn, mints)), ...TOKENS };

  const input: EvaluationInput = {
    reportId: randomUUID(),
    createdAt: new Date().toISOString(),
    subject: {
      cluster: params.cluster,
      multisig: params.multisig,
      proposal: capture.proposalAddress,
      transactionIndex: params.transactionIndex,
      title: capture.vault
        ? t(`Transacción de bóveda ${params.transactionIndex} (bóveda ${capture.vault.vaultIndex})`, `Vault transaction ${params.transactionIndex} (vault ${capture.vault.vaultIndex})`)
        : t(`Transacción de configuración ${params.transactionIndex}`, `Config transaction ${params.transactionIndex}`),
    },
    policy: params.policy ?? demoPolicy(locale),
    before: capture.before,
    actions: capture.actions,
    ...(capture.vault ? { vault: capture.vault } : {}),
    tokens,
    stateCapture: capture.capture,
    scenario: "live",
    spendingLimitsUnknown: !capture.spendingLimitsRead,
    extraLimitations,
    locale,
  };
  return { report: evaluate(input), capture, input };
}
