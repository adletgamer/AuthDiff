import { Suspense } from "react";
import type { Metadata } from "next";
import type { VerificationReport } from "@authdiff/domain";
import { Cabecera } from "../components";
import { ReportView } from "../report-view";
import { reevaluate, runVerification, VerificationInputError, type SupportedCluster, type VerificationResult } from "@/lib/verify";
import { sandboxSimulationEnabled, simulateInSandbox, SimulationError } from "@/lib/simulate-sandbox";

export const metadata: Metadata = { title: "Verificar una propuesta · AuthDiff" };
export const dynamic = "force-dynamic";
// La simulación en el fork corre en un sandbox y puede tardar hasta un par de minutos.
export const maxDuration = 300;

type Search = { cluster?: string; multisig?: string; tx?: string; sim?: string };

async function result(search: Search) {
  if (!search.multisig || !search.tx) return null;
  const cluster: SupportedCluster = search.cluster === "mainnet-beta" ? "mainnet-beta" : "devnet";
  try {
    const verification = await runVerification({ cluster, multisig: search.multisig.trim(), transactionIndex: search.tx.trim() });
    return { kind: "ok", verification } as const;
  } catch (e) {
    if (e instanceof VerificationInputError) return { kind: "error", error: e.message } as const;
    console.error("verificar", e);
    return { kind: "error", error: "No pudimos leer la red. Reintenta en unos segundos." } as const;
  }
}

/** Corre el fork y devuelve el informe re-evaluado con la evidencia simulada. */
async function SimulatedReport({ verification, discardHref }: { verification: VerificationResult; discardHref: string }) {
  const { subject } = verification.report;
  let report: VerificationReport;
  try {
    const simulation = await simulateInSandbox({
      cluster: subject.cluster as SupportedCluster,
      multisig: subject.multisig,
      transactionIndex: subject.transactionIndex,
    });
    report = reevaluate(verification.input, simulation);
  } catch (e) {
    console.error("simulación", e);
    const message = e instanceof SimulationError ? e.message : "El sandbox no respondió.";
    return <ReportView report={verification.report} discardHref={discardHref} simulation={{ state: "failed", message }} proposalStatus={verification.capture.proposalStatus} />;
  }
  return <ReportView report={report} discardHref={discardHref} simulation={{ state: "done" }} proposalStatus={verification.capture.proposalStatus} />;
}

export default async function Verificar({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const res = await result(search);
  // La simulación en fork solo cubre cambios de configuración.
  const simEnabled = sandboxSimulationEnabled() && !(res?.kind === "ok" && res.verification.capture.vault);
  const wantsSim = search.sim === "1" && simEnabled;
  const base = res?.kind === "ok"
    ? `/verificar?${new URLSearchParams({ cluster: res.verification.report.subject.cluster, multisig: res.verification.report.subject.multisig, tx: res.verification.report.subject.transactionIndex })}`
    : "/verificar";

  return (
    <>
      <Cabecera actual="verificar" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1>Verificar una propuesta de Squads</h1>
          <p style={{ maxWidth: 700, color: "var(--texto-2)" }}>
            Lee la propuesta directamente de la red, sea un cambio de configuración o una transacción de bóveda (pagos, autoridades, actualizaciones), y la compara con la política.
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
        {res?.kind === "ok" && !wantsSim && (
          <ReportView
            report={res.verification.report}
            discardHref="/verificar"
            simulation={simEnabled ? { state: "available", href: `${base}&sim=1` } : undefined}
            proposalStatus={res.verification.capture.proposalStatus}
          />
        )}
        {res?.kind === "ok" && wantsSim && (
          <Suspense fallback={<ReportView report={res.verification.report} discardHref="/verificar" simulation={{ state: "running" }} proposalStatus={res.verification.capture.proposalStatus} />}>
            <SimulatedReport verification={res.verification} discardHref="/verificar" />
          </Suspense>
        )}
      </main>
    </>
  );
}
