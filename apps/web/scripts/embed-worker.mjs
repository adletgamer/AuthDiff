// Embebe el simulador del worker en la web para que el sandbox corra
// exactamente la misma versión que este despliegue. Se ejecuta antes de
// typecheck y build; el archivo generado no se versiona.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const worker = join(here, "../../worker");
const out = join(here, "../lib/generated/worker-scripts.ts");
const read = (f) => readFileSync(join(worker, f), "utf8");

mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  `// Generado por scripts/embed-worker.mjs. No editar.\n` +
    `export const SIMULATE_SCRIPT = ${JSON.stringify(read("simulate.mjs"))};\n` +
    `export const RUN_SCRIPT = ${JSON.stringify(read("run.sh"))};\n`,
);
console.log("worker embebido en", out);
