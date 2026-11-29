import type { Metadata } from "next";
import { Connection, PublicKey } from "@solana/web3.js";
import { shortAddress } from "@authdiff/verification";
import { Cabecera, Glyph } from "../components";
import { DEVNET_RUN, GUARD_PROGRAM_ID, SURFPOOL_CASES, type GuardCase } from "@/lib/guard-results";

export const metadata: Metadata = { title: "Guard on-chain · AuthDiff" };
export const revalidate = 60;

const RPC = process.env.SOLANA_RPC_DEVNET ?? "https://api.devnet.solana.com";
const explorer = (kind: "address" | "tx", id: string) => `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;

async function programState(): Promise<{ deployed: boolean; slot: number | null; error?: string }> {
  try {
    const res = await new Connection(RPC, "confirmed").getAccountInfoAndContext(new PublicKey(GUARD_PROGRAM_ID));
    return { deployed: !!res.value?.executable, slot: res.context.slot };
  } catch {
    return { deployed: false, slot: null, error: "No pudimos consultar devnet ahora." };
  }
}

function Resultado({ c }: { c: GuardCase }) {
  return c.outcome === "accepted" ? (
    <span className="estado estado-pass"><Glyph kind="pass" size={18} />Aceptado</span>
  ) : (
    <span className="estado estado-violation"><Glyph kind="violation" size={18} />Rechazado: <span className="mono">{c.rejectionCause}</span></span>
  );
}

export default async function Guard() {
  const state = await programState();
  const run = DEVNET_RUN;
  const cases = run?.cases ?? SURFPOOL_CASES;

  return (
    <>
      <Cabecera actual="guard" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1>El guard: la política, aplicada on-chain</h1>
          <p style={{ maxWidth: 720, color: "var(--texto-2)" }}>
            <span className="mono">authdiff-guard</span> es un programa Anchor que se convierte en el <span className="mono">config_authority</span> de
            un multisig de Squads. Desde ese momento, un cambio de umbral o de demora solo se aplica si lo aprobaron los votantes
            actuales <b>y</b> cumple la política. Lo que AuthDiff advierte antes de firmar, el guard lo hace cumplir.
          </p>
        </div>

        <section aria-labelledby="estado" className="panel">
          <h2 id="estado">Estado en devnet</h2>
          <dl className="ficha">
            <div><dt>Programa</dt><dd className="mono"><a href={explorer("address", GUARD_PROGRAM_ID)} target="_blank" rel="noreferrer">{shortAddress(GUARD_PROGRAM_ID)}</a></dd></div>
            <div>
              <dt>Despliegue</dt>
              <dd>
                {state.error
                  ? state.error
                  : state.deployed
                    ? `Desplegado (leído en el slot ${state.slot})`
                    : "Aún no desplegado en devnet: probado en Surfpool, un fork de devnet"}
              </dd>
            </div>
            {run && (
              <>
                <div><dt>Multisig de la demo</dt><dd className="mono"><a href={explorer("address", run.multisig)} target="_blank" rel="noreferrer">{shortAddress(run.multisig)}</a></dd></div>
                <div><dt>Política</dt><dd className="mono"><a href={explorer("address", run.policy)} target="_blank" rel="noreferrer">{shortAddress(run.policy)}</a></dd></div>
              </>
            )}
          </dl>
          <p style={{ fontSize: 15 }}>Política de la demo: umbral mínimo de 3 firmas y demora entre 1 y 7 días.</p>
        </section>

        <section aria-labelledby="casos" className="panel">
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h2 id="casos">Qué deja pasar y qué no</h2>
            <p style={{ color: "var(--texto-2)", fontSize: 15 }}>
              {run
                ? `Ejecutado en devnet el ${new Date(run.createdAt).toLocaleString("es-PE", { timeZone: "America/Lima" })}. Cada caso enlaza su transacción.`
                : "Resultados de la corrida en Surfpool (fork de devnet). Al desplegar en devnet, esta tabla muestra las transacciones reales."}
            </p>
          </div>
          <div className="tabla-caja">
            <table>
              <thead>
                <tr><th scope="col">Caso</th><th scope="col">Intento</th><th scope="col">Resultado</th></tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">{c.id}</th>
                    <td>
                      {c.description}
                      {c.signature && (
                        <> · <a href={explorer("tx", c.signature)} target="_blank" rel="noreferrer">transacción</a></>
                      )}
                    </td>
                    <td><Resultado c={c} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="nota">
            E y F son los intentos de saltarse el guard: Squads los rechaza porque el multisig es controlado y su autoridad es el PDA del guard.
          </p>
        </section>
      </main>
    </>
  );
}
