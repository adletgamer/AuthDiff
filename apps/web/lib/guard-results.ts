// Resultados del programa authdiff-guard. SURFPOOL son los casos ya probados
// en un fork de devnet; DEVNET se rellena con la salida de
// scripts/deploy-guard-devnet.sh (guard-devnet.json) cuando el programa se
// despliega en devnet. Solo datos públicos: direcciones y firmas.

export const GUARD_PROGRAM_ID = process.env.AUTHDIFF_GUARD_PROGRAM_ID ?? "CmcE8AwybY3Jxekx1Hp58YEfDnFd4RmnSTdVudx9KykG";

export interface GuardCase {
  id: string;
  description: string;
  descriptionEn: string;
  outcome: "accepted" | "rejected";
  rejectionCause?: string;
  signature?: string;
}

export interface GuardDevnetRun {
  createdAt: string;
  programId: string;
  multisig: string;
  guard: string;
  policy: string;
  signatures: { createMultisig: string; initPolicy: string };
  cases: GuardCase[];
  final: { threshold: number; timeLockSeconds: number };
}

export const SURFPOOL_CASES: GuardCase[] = [
  { id: "A", description: "Bajar el umbral a 2 con 3 aprobaciones", descriptionEn: "Lower the threshold to 2 with 3 approvals", outcome: "rejected", rejectionCause: "ThresholdBelowPolicy" },
  { id: "B", description: "Poner la demora en 0 segundos con 3 aprobaciones", descriptionEn: "Set the delay to 0 seconds with 3 approvals", outcome: "rejected", rejectionCause: "TimeLockBelowPolicy" },
  { id: "C", description: "Poner la demora en 1 día con 3 aprobaciones", descriptionEn: "Set the delay to 1 day with 3 approvals", outcome: "accepted" },
  { id: "D", description: "Subir el umbral a 4 con solo 2 aprobaciones", descriptionEn: "Raise the threshold to 4 with only 2 approvals", outcome: "rejected", rejectionCause: "NotEnoughApprovals" },
  { id: "E", description: "Saltarse el guard con una transacción de configuración directa", descriptionEn: "Bypass the guard with a direct config transaction", outcome: "rejected", rejectionCause: "NotSupportedForControlled" },
  { id: "F", description: "Usar una llave humana como config_authority", descriptionEn: "Use a human key as config_authority", outcome: "rejected", rejectionCause: "Unauthorized" },
];

export const DEVNET_RUN: GuardDevnetRun | null = null;
