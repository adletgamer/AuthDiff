// Frontera con Squads v4. Aquí, y solo aquí, se usará @sqds/multisig
// (que depende de @solana/web3.js 1.x). Hacia fuera solo salen tipos de
// @authdiff/domain: strings base58 y enteros serializados.
//
// Pendiente del spike del Sprint 0 (ver docs/SPRINTS.md): fijar versiones y
// demostrar lectura y decodificación de una config transaction en devnet.
import type { Address, Cluster, ConfigAction, MultisigSnapshot } from "@authdiff/domain";

export const SQUADS_V4_PROGRAM_ID = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";

export interface ProposalRef {
  cluster: Cluster;
  multisig: Address;
  transactionIndex: string;
}

export interface DecodedConfigProposal {
  ref: ProposalRef;
  proposalAddress: Address;
  configTransactionAddress: Address;
  /** Bytes crudos de la cuenta, en base64, para el registro de evidencia. */
  rawAccountBase64: string;
  actions: ConfigAction[];
}

export interface SquadsReader {
  readMultisig(cluster: Cluster, multisig: Address): Promise<MultisigSnapshot>;
  readConfigProposal(ref: ProposalRef): Promise<DecodedConfigProposal>;
}

export function notImplemented(): never {
  throw new Error("squads-adapter: pendiente del spike de compatibilidad (Sprint 0)");
}
