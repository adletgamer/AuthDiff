import type { Metadata } from "next";
import { Cabecera } from "../components";
import { ReportView } from "../report-view";
import { runVerification, VerificationInputError, type SupportedCluster } from "@/lib/verify";

export const metadata: Metadata = { title: "Verificar una propuesta · AuthDiff" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Search = { cluster?: string; multisig?: string; tx?: string };

async function result(search: Search) {
  if (!search.multisig || !search.tx) return null;
  const cluster: SupportedCluster = search.cluster === "mainnet-beta" ? "mainnet-beta" : "devnet";
  try {
    const { report } = await runVerification({ cluster, multisig: search.multisig.trim(), transactionIndex: search.tx.trim() });
    return { kind: "ok", report } as const;
  } catch (e) {
    if (e instanceof VerificationInputError) return { kind: "error", error: e.message } as const;
    console.error("verificar", e);
    return { kind: "error", error: "No pudimos leer la red. Reintenta en unos segundos." } as const;
  }
}

export default async function Verificar({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const res = await result(search);

  return (
    <>
      <Cabecera actual="verificar" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1>Verificar una propuesta de Squads</h1>
          <p style={{ maxWidth: 700, color: "var(--texto-2)" }}>
            Lee el multisig y la transacción de configuración directamente de la red, calcula qué podrá hacer cada autoridad y lo compara con la política.
          </p>
        </div>

        <form className="panel formulario" action="/verificar" method="get">
          <div className="campo">
            <label htmlFor="cluster">Red</label>
            <select id="cluster" name="cluster" defaultValue={search.cluster ?? "devnet"}>
              <option value="devnet">devnet</option>
              <option value="mainnet-beta">mainnet-beta (solo lectura)</option>
            </select>
          </div>
          <div className="campo campo-ancho">
            <label htmlFor="multisig">Dirección del multisig</label>
            <input id="multisig" name="multisig" className="mono" required defaultValue={search.multisig ?? ""} autoComplete="off" spellCheck={false} />
          </div>
          <div className="campo">
            <label htmlFor="tx">Transacción n.º</label>
            <input id="tx" name="tx" inputMode="numeric" pattern="\d+" required defaultValue={search.tx ?? ""} />
          </div>
          <button type="submit" className="boton boton-primario">Verificar</button>
        </form>

        {res?.kind === "error" && (
          <div role="alert" className="panel v-REVIEW_REQUIRED">
            <p><b>No se pudo verificar.</b> {res.error}</p>
          </div>
        )}
        {res?.kind === "ok" && <ReportView report={res.report} discardHref="/verificar" />}
      </main>
    </>
  );
}
