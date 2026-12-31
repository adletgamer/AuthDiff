import type { Metadata } from "next";
import { formatAmount, shortAddress, type QuantumAssessment } from "@authdiff/verification";
import { Cabecera } from "../components";
import { MAX_MULTISIGS, parseAddresses, runQuantumAssessment } from "@/lib/quantum";
import type { SupportedCluster } from "@/lib/verify";

export const metadata: Metadata = { title: "Preparación cuántica · AuthDiff" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Search = { cluster?: string; multisigs?: string };

const KIND = { ed25519: "Llave Ed25519", program: "Programa (sin verificar)", authdiff_guard: "authdiff-guard" } as const;
const ROLE: Record<string, string> = { initiate: "inicia", vote: "vota", execute: "ejecuta" };
const ROTATE = { yes: "Sí", no: "No", depends: "Depende de un programa" } as const;

const needed = (n: number | null) => (n === null ? "No basta con llaves Ed25519" : n === 1 ? "1 llave" : `${n} llaves`);

function Assessment({ a, tokens }: { a: QuantumAssessment & { slot: number }; tokens: Record<string, { symbol: string; decimals: number }> }) {
  const unknownLimits = a.issues.some((i) => i.code === "limits-unknown");
  const headline = a.level === "exposed"
    ? `${a.weakest === 1 ? "Basta 1 llave" : `Bastan ${a.weakest} llaves`} para mover fondos o tomar el control`
    : "No se puede determinar";
  return (
    <section className={`panel ${a.level === "exposed" ? "v-REVIEW_REQUIRED" : "v-INCONCLUSIVE"}`}>
      <h2>{headline}</h2>
      <p className="mono" style={{ overflowWrap: "anywhere" }}>{a.multisig}</p>
      <div className="tabla-caja tabla-ajustada">
        <table>
          <tbody>
            <tr><th scope="row">Por propuesta (umbral {a.threshold})</th><td>{needed(a.keysNeeded.proposal)}</td></tr>
            <tr><th scope="row">Por límite de gasto, sin propuesta</th><td>{unknownLimits ? "No se pudo leer" : a.keysNeeded.spendingLimit === null ? "No hay" : needed(1)}</td></tr>
            <tr><th scope="row">Por la autoridad de configuración</th><td>{a.keysNeeded.configAuthority === null ? "No aplica" : needed(1)}</td></tr>
            {Object.entries(a.oneKeyAmounts).map(([mint, amount]) => (
              <tr key={mint}>
                <th scope="row">Con una sola llave sale, por periodo</th>
                <td>{tokens[mint] ? formatAmount(amount, tokens[mint].decimals, tokens[mint].symbol) : `${amount} unidades de ${shortAddress(mint)}`}</td>
              </tr>
            ))}
            <tr><th scope="row">¿Puede rotar sus firmantes hoy?</th><td>{ROTATE[a.canRotate]}</td></tr>
          </tbody>
        </table>
      </div>

      {a.issues.length > 0 && (
        <>
          <h3>Qué lo frena</h3>
          <ul>{a.issues.map((i) => <li key={i.code}>{i.message}</li>)}</ul>
        </>
      )}

      <h3>Orden de trabajo</h3>
      <ol>{a.plan.map((step) => <li key={step}>{step}</li>)}</ol>

      <details>
        <summary>Inventario de firmantes ({a.keys.length})</summary>
        <div className="tabla-caja tabla-ajustada">
          <table>
            <thead><tr><th>Dirección</th><th>Tipo</th><th>Puede</th></tr></thead>
            <tbody>
              {a.keys.map((k) => (
                <tr key={k.address}>
                  <th scope="row" className="mono" title={k.address}>{shortAddress(k.address)}</th>
                  <td>{KIND[k.kind]}</td>
                  <td>{[
                    ...k.permissions.map((p) => ROLE[p] ?? p),
                    ...(k.limits > 0 ? [`${k.limits} límite(s)`] : []),
                    ...(k.isConfigAuthority ? ["configura"] : []),
                  ].join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="nota">Leído en el slot {a.slot}.</p>
    </section>
  );
}

export default async function Cuantico({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const cluster: SupportedCluster = search.cluster === "mainnet-beta" ? "mainnet-beta" : "devnet";
  const addresses = parseAddresses(search.multisigs ?? "");
  const result = addresses.length > 0 ? await runQuantumAssessment(cluster, addresses) : null;
  const cbom = `/api/v1/quantum?${new URLSearchParams({ cluster, multisigs: addresses.join(",") })}`;

  return (
    <>
      <Cabecera actual="cuantico" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1>Preparación cuántica de tus multisigs</h1>
          <p style={{ maxWidth: 700, color: "var(--texto-2)" }}>
            Cuántas llaves habría que romper para mover fondos, qué impide cambiarlas y en qué orden hacerlo.
            Hoy no existe una computadora cuántica capaz de romper Ed25519; la misma cuenta vale para llaves robadas.
          </p>
        </div>

        <form className="panel formulario" action="/cuantico" method="get">
          <div className="campo">
            <label htmlFor="cluster">Red</label>
            <select id="cluster" name="cluster" defaultValue={cluster}>
              <option value="devnet">devnet</option>
              <option value="mainnet-beta">mainnet-beta (solo lectura)</option>
            </select>
          </div>
          <div className="campo campo-ancho">
            <label htmlFor="multisigs">Direcciones de multisig (hasta {MAX_MULTISIGS}, una por línea)</label>
            <textarea id="multisigs" name="multisigs" className="mono" rows={4} required defaultValue={addresses.join("\n")} spellCheck={false} />
          </div>
          <button type="submit" className="boton boton-primario">Diagnosticar</button>
        </form>

        {addresses.length > MAX_MULTISIGS && (
          <div role="alert" className="panel v-REVIEW_REQUIRED"><p>Solo se analizan las primeras {MAX_MULTISIGS} direcciones.</p></div>
        )}
        {result?.errors.map((e) => (
          <div key={e.address} role="alert" className="panel v-REVIEW_REQUIRED">
            <p><b>No se pudo leer</b> <span className="mono">{e.address}</span>. {e.message}</p>
          </div>
        ))}

        {result && result.shared.length > 0 && (
          <section className="panel">
            <h2>Empieza por las llaves compartidas</h2>
            <ul>
              {result.shared.map((s) => (
                <li key={s.address}>
                  <span className="mono">{shortAddress(s.address)}</span> ({KIND[s.kind]}) está en {s.multisigs.length} multisigs.
                </li>
              ))}
            </ul>
          </section>
        )}

        {result?.assessments.map((a) => <Assessment key={a.multisig} a={a} tokens={result.tokens} />)}

        {result && result.assessments.length > 0 && result.errors.length === 0 && (
          <p><a href={cbom}>Descargar el inventario criptográfico (CBOM, CycloneDX 1.6)</a></p>
        )}
      </main>
    </>
  );
}
