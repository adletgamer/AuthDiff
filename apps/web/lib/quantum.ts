// Diagnóstico cuántico de uno o varios multisigs: lectura real + reglas deterministas.
import { Connection } from "@solana/web3.js";
import { assessQuantum, sharedSigners, TOKENS, type QuantumAssessment } from "@authdiff/verification";
import {
  captureMultisig,
  NotASquadsMultisigError,
  ProposalNotFoundError,
  readMintDecimals,
  signerKinds,
} from "@authdiff/squads-adapter";
import { RPC, type SupportedCluster } from "./verify";
import type { Locale } from "./locale";

/** Cada multisig cuesta varias lecturas al RPC. */
export const MAX_MULTISIGS = 10;

export function parseAddresses(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
}

export async function runQuantumAssessment(cluster: SupportedCluster, addresses: string[], locale: Locale = "es") {
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  const conn = new Connection(RPC[cluster], "confirmed");
  const assessments: (QuantumAssessment & { slot: number })[] = [];
  const errors: { address: string; message: string }[] = [];
  // En serie: los RPC públicos limitan las lecturas simultáneas.
  for (const address of addresses.slice(0, MAX_MULTISIGS)) {
    try {
      const { snapshot, slot, spendingLimitsRead } = await captureMultisig(conn, address, locale);
      const assessment = assessQuantum({ snapshot, kindOf: signerKinds(address), limitsUnknown: !spendingLimitsRead, locale });
      assessments.push({ ...assessment, slot });
    } catch (e) {
      const known = e instanceof ProposalNotFoundError || e instanceof NotASquadsMultisigError;
      const invalid = e instanceof Error && /Invalid public key|Non-base58/i.test(e.message);
      if (!known && !invalid) console.error("cuantico", e);
      errors.push({
        address,
        message: known ? (e as Error).message : invalid ? t("La dirección no es válida.", "The address is not valid.") : t("No pudimos leer la red. Reintenta en unos segundos.", "We could not read the network. Try again in a few seconds."),
      });
    }
  }
  const mints = assessments.flatMap((a) => Object.keys(a.oneKeyAmounts));
  const tokens = { ...(await readMintDecimals(conn, mints)), ...TOKENS };
  return { assessments, errors, shared: sharedSigners(assessments), tokens };
}
