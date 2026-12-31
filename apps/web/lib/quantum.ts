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

/** Cada multisig cuesta varias lecturas al RPC. */
export const MAX_MULTISIGS = 10;

export function parseAddresses(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
}

export async function runQuantumAssessment(cluster: SupportedCluster, addresses: string[]) {
  const conn = new Connection(RPC[cluster], "confirmed");
  const assessments: (QuantumAssessment & { slot: number })[] = [];
  const errors: { address: string; message: string }[] = [];
  // En serie: los RPC públicos limitan las lecturas simultáneas.
  for (const address of addresses.slice(0, MAX_MULTISIGS)) {
    try {
      const { snapshot, slot, spendingLimitsRead } = await captureMultisig(conn, address);
      const assessment = assessQuantum({ snapshot, kindOf: signerKinds(address), limitsUnknown: !spendingLimitsRead });
      assessments.push({ ...assessment, slot });
    } catch (e) {
      const known = e instanceof ProposalNotFoundError || e instanceof NotASquadsMultisigError;
      const invalid = e instanceof Error && /Invalid public key|Non-base58/i.test(e.message);
      if (!known && !invalid) console.error("cuantico", e);
      errors.push({
        address,
        message: known ? (e as Error).message : invalid ? "La dirección no es válida." : "No pudimos leer la red. Reintenta en unos segundos.",
      });
    }
  }
  const mints = assessments.flatMap((a) => Object.keys(a.oneKeyAmounts));
  const tokens = { ...(await readMintDecimals(conn, mints)), ...TOKENS };
  return { assessments, errors, shared: sharedSigners(assessments), tokens };
}
