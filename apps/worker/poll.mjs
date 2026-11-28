// Bucle del worker persistente: reclama trabajos de Supabase, simula cada uno
// en un fork NUEVO de Surfpool (run.sh) y deja el resultado. La web re-evalúa.
//
// Variables: SUPABASE_URL, SUPABASE_SECRET_KEY (solo en esta máquina, nunca en
// el cliente), WORKER_ID (opcional), POLL_MS (opcional, 3000 por defecto).
import { spawn } from "node:child_process";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const URL_BASE = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) {
  console.error("Faltan SUPABASE_URL y SUPABASE_SECRET_KEY.");
  process.exit(2);
}
const WORKER_ID = process.env.WORKER_ID ?? `${hostname()}-${process.pid}`;
const POLL_MS = Number(process.env.POLL_MS ?? 3000);
const JOB_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const RUN = join(dirname(fileURLToPath(import.meta.url)), "run.sh");

const headers = {
  apikey: KEY,
  "content-type": "application/json",
  // Las claves heredadas son JWT y van también como Bearer; las sb_secret_ no.
  ...(KEY.startsWith("eyJ") ? { authorization: `Bearer ${KEY}` } : {}),
};

async function rest(path, init = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

const claim = async () => (await rest("rpc/claim_simulation_job", { method: "POST", body: JSON.stringify({ p_worker_id: WORKER_ID }) }))[0] ?? null;

const finish = (id, patch) =>
  rest(`simulation_jobs?id=eq.${id}&worker_id=eq.${encodeURIComponent(WORKER_ID)}`, {
    method: "PATCH",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({ ...patch, finished_at: new Date().toISOString() }),
  });

function simulate(job) {
  const network = job.cluster === "mainnet-beta" ? "mainnet" : "devnet";
  return new Promise((resolve, reject) => {
    const child = spawn(RUN, [network, job.multisig_address, job.transaction_index], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), JOB_TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(err.split("\n").filter(Boolean).slice(-3).join(" | ").slice(0, 500) || `código ${code}`));
      try {
        resolve(JSON.parse(out));
      } catch {
        reject(new Error("La simulación no devolvió JSON válido."));
      }
    });
  });
}

const log = (...a) => console.log(new Date().toISOString(), ...a);
log(`worker ${WORKER_ID} listo`);

let stopping = false;
process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));

while (!stopping) {
  let job = null;
  try {
    job = await claim();
  } catch (e) {
    log("no se pudo reclamar:", e.message);
  }
  if (!job) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    continue;
  }
  log(`simulando ${job.id} (${job.cluster} ${job.multisig_address} #${job.transaction_index}, intento ${job.attempts})`);
  try {
    const { evidenceByRule, observedAfter, executedHere } = await simulate(job);
    await finish(job.id, { status: "done", result: { evidenceByRule, observedAfter, executedHere }, error: null });
    log(`listo ${job.id}`);
  } catch (e) {
    const final = job.attempts >= MAX_ATTEMPTS;
    await finish(job.id, { status: final ? "failed" : "queued", error: e.message }).catch((x) => log("no se pudo guardar el error:", x.message));
    log(`${final ? "falló" : "reintentará"} ${job.id}: ${e.message}`);
  }
}
log("worker detenido");
