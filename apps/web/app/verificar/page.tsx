import { Suspense } from "react";
import type { Metadata } from "next";
import type { VerificationReport } from "@authdiff/domain";
import { Cabecera } from "../components";
import { ReportView } from "../report-view";
import { reevaluate, runVerification, VerificationInputError, type SupportedCluster, type VerificationResult } from "@/lib/verify";
import { sandboxSimulationEnabled, simulateInSandbox, SimulationError } from "@/lib/simulate-sandbox";
import { getTranslator } from "@/lib/i18n";
import type { Locale } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t("Verificar una propuesta · AuthDiff", "Verify a proposal · AuthDiff") };
}
export const dynamic = "force-dynamic";
// La simulación en el fork corre en un sandbox y puede tardar hasta un par de minutos.
export const maxDuration = 300;

type Search = { cluster?: string; multisig?: string; tx?: string; sim?: string };

async function result(search: Search, locale: Locale) {
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  if (!search.multisig || !search.tx) return null;
  const cluster: SupportedCluster = search.cluster === "mainnet-beta" ? "mainnet-beta" : "devnet";
  try {
    const verification = await runVerification({ cluster, multisig: search.multisig.trim(), transactionIndex: search.tx.trim(), locale });
    return { kind: "ok", verification } as const;
  } catch (e) {
    if (e instanceof VerificationInputError) return { kind: "error", error: e.message } as const;
    console.error("verificar", e);
    return { kind: "error", error: t("No pudimos leer la red. Reintenta en unos segundos.", "We could not read the network. Try again in a few seconds.") } as const;
  }
}

/** Corre el fork y devuelve el informe re-evaluado con la evidencia simulada. */
async function SimulatedReport({ verification, discardHref, locale }: { verification: VerificationResult; discardHref: string; locale: Locale }) {
  const { subject } = verification.report;
  let report: VerificationReport;
  try {
    const simulation = await simulateInSandbox({
      cluster: subject.cluster as SupportedCluster,
      multisig: subject.multisig,
      transactionIndex: subject.transactionIndex,
      locale,
    });
    report = reevaluate(verification.input, simulation);
  } catch (e) {
    console.error("simulación", e);
    const message = e instanceof SimulationError ? e.message : locale === "en" ? "The sandbox did not respond." : "El sandbox no respondió.";
    return <ReportView locale={locale} report={verification.report} discardHref={discardHref} simulation={{ state: "failed", message }} proposalStatus={verification.capture.proposalStatus} />;
  }
  return <ReportView locale={locale} report={report} discardHref={discardHref} simulation={{ state: "done" }} proposalStatus={verification.capture.proposalStatus} />;
}

export default async function Verificar({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const { locale, t } = await getTranslator();
  const res = await result(search, locale);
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
          <h1>{t("Verificar una propuesta de Squads", "Verify a Squads proposal")}</h1>
          <p style={{ maxWidth: 700, color: "var(--texto-2)" }}>
            {t("Lee la propuesta directamente de la red, sea un cambio de configuración o una transacción de bóveda (pagos, autoridades, actualizaciones), y la compara con la política.", "Reads the proposal straight from the network, whether it changes settings or is a vault transaction (payments, authorities, upgrades), and compares it with your policy.")}
          </p>
        </div>

        <form className="panel formulario" action="/verificar" method="get">
          <div className="campo">
            <label htmlFor="cluster">{t("Red", "Network")}</label>
            <select id="cluster" name="cluster" defaultValue={search.cluster ?? "devnet"}>
              <option value="devnet">devnet</option>
              <option value="mainnet-beta">{t("mainnet-beta (solo lectura)", "mainnet-beta (read only)")}</option>
            </select>
          </div>
          <div className="campo campo-ancho">
            <label htmlFor="multisig">{t("Dirección del multisig", "Multisig address")}</label>
            <input id="multisig" name="multisig" className="mono" required defaultValue={search.multisig ?? ""} autoComplete="off" spellCheck={false} />
          </div>
          <div className="campo">
            <label htmlFor="tx">{t("Transacción n.º", "Transaction #")}</label>
            <input id="tx" name="tx" inputMode="numeric" pattern="\d+" required defaultValue={search.tx ?? ""} />
          </div>
          <button type="submit" className="boton boton-primario">{t("Verificar", "Verify")}</button>
        </form>

        {res?.kind === "error" && (
          <div role="alert" className="panel v-REVIEW_REQUIRED">
            <p><b>{t("No se pudo verificar.", "Could not verify.")}</b> {res.error}</p>
          </div>
        )}
        {res?.kind === "ok" && !wantsSim && (
          <ReportView
            locale={locale}
            report={res.verification.report}
            discardHref="/verificar"
            simulation={simEnabled ? { state: "available", href: `${base}&sim=1` } : undefined}
            proposalStatus={res.verification.capture.proposalStatus}
          />
        )}
        {res?.kind === "ok" && wantsSim && (
          <Suspense fallback={<ReportView locale={locale} report={res.verification.report} discardHref="/verificar" simulation={{ state: "running" }} proposalStatus={res.verification.capture.proposalStatus} />}>
            <SimulatedReport verification={res.verification} discardHref="/verificar" locale={locale} />
          </Suspense>
        )}
      </main>
    </>
  );
}
