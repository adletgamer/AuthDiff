// Simulación bajo demanda: fork efímero del sandbox base (Surfpool y
// dependencias ya instalados), corre el simulador de este despliegue y valida
// su salida antes de que llegue al motor. La web nunca ejecuta Surfpool.
import { Sandbox } from "@vercel/sandbox";
import type { Cluster, SimulationResult } from "@authdiff/domain";
import { SimulationResultSchema } from "@authdiff/api-contracts";
import { RUN_SCRIPT, SIMULATE_SCRIPT } from "./generated/worker-scripts";

const BASE_SANDBOX = process.env.AUTHDIFF_SIM_SANDBOX ?? "authdiff-spikes";
const WORKDIR = "/vercel/worker";
const PATH_PREFIX = "$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.local/bin";

export function sandboxSimulationEnabled(): boolean {
  return process.env.AUTHDIFF_SANDBOX_SIM === "1";
}

export class SimulationError extends Error {}

export async function simulateInSandbox(params: {
  cluster: Extract<Cluster, "devnet" | "mainnet-beta">;
  multisig: string;
  transactionIndex: string;
  locale?: "es" | "en";
}): Promise<SimulationResult> {
  const t = (es: string, en: string) => (params.locale === "en" ? en : es);
  // Validación estricta: estos valores llegan como argumentos al shell del sandbox.
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(params.multisig)) throw new SimulationError(t("Dirección inválida.", "Invalid address."));
  if (!/^\d{1,19}$/.test(params.transactionIndex)) throw new SimulationError(t("Índice inválido.", "Invalid index."));
  const network = params.cluster === "mainnet-beta" ? "mainnet" : "devnet";

  const sandbox = await Sandbox.fork({ sourceSandbox: BASE_SANDBOX, persistent: false, timeout: 4 * 60_000 });
  try {
    await sandbox.writeFiles([
      { path: `${WORKDIR}/simulate.mjs`, content: Buffer.from(SIMULATE_SCRIPT) },
      { path: `${WORKDIR}/run.sh`, content: Buffer.from(RUN_SCRIPT), mode: 0o755 },
    ]);
    // Argumentos posicionales: nada del usuario se interpola en el script.
    const cmd = await sandbox.runCommand({
      cmd: "bash",
      args: ["-c", `export PATH="${PATH_PREFIX}:$PATH"; cd ${WORKDIR} && exec ./run.sh "$@"`, "authdiff", network, params.multisig, params.transactionIndex],
    });
    const stdout = await cmd.stdout();
    if (cmd.exitCode !== 0) {
      const stderr = (await cmd.stderr()).split("\n").filter(Boolean).slice(-2).join(" | ");
      throw new SimulationError(`${t("El simulador terminó con código", "The simulator exited with code")} ${cmd.exitCode}: ${stderr.slice(0, 300)}`);
    }
    let raw: unknown;
    try {
      raw = JSON.parse(stdout);
    } catch {
      throw new SimulationError(t("El simulador no devolvió JSON válido.", "The simulator did not return valid JSON."));
    }
    const parsed = SimulationResultSchema.safeParse(raw);
    if (!parsed.success) throw new SimulationError(t("La salida del simulador no cumple el contrato.", "The simulator output does not match the contract."));
    return parsed.data;
  } finally {
    await sandbox.stop().catch(() => undefined);
    await sandbox.delete().catch(() => undefined);
  }
}
