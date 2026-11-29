// Worker de verificación: proceso Node persistente en un contenedor Linux.
// No corre en Vercel: necesita lanzar Surfpool y controlar procesos, memoria
// y duración. Contrato de etapas; la implementación vive en simulate.mjs, run.sh y poll.mjs.
import type { JobStatus, VerificationReport } from "@authdiff/domain";

export type Stage = "queued" | "reading_state" | "simulating" | "evaluating" | "done";

export interface Job {
  id: string;
  organizationId: string;
  idempotencyKey: string;
  status: JobStatus;
  stage: Stage;
  attempt: number;
  leaseExpiresAt: string | null;
}

/**
 * Secuencia de cada trabajo. El mensaje de la cola se confirma solo después
 * de guardar informe y evidencias, así una caída no duplica resultados.
 */
export const JOB_STEPS = [
  "Validar la propuesta, sus cuentas y los programas involucrados",
  "Recoger el estado necesario y registrar su procedencia",
  "Construir el escenario en un Surfpool aislado",
  "Ejecutar el cambio propuesto",
  "Intentar las operaciones que representan cada capacidad",
  "Comparar los resultados con la versión de política",
  "Guardar informe y evidencias, y después confirmar el mensaje",
] as const;

export interface JobRunner {
  run(job: Job): Promise<VerificationReport>;
}
