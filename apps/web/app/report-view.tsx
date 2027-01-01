import type { Locale, VerificationReport } from "@authdiff/domain";
import { shortAddress, translator } from "@authdiff/verification";
import { Estado, VerdictGlyph, verdictLabel } from "./components";
import { RejectButton } from "./reject-button";

/** Vista del informe, compartida por los escenarios de demostración y las verificaciones en vivo. */
export type SimulationState =
  | { state: "available"; href: string }
  | { state: "running" }
  | { state: "done" }
  | { state: "failed"; message: string };

export function ReportView({
  report,
  discardHref = "/",
  simulation,
  proposalStatus,
  locale,
}: {
  report: VerificationReport;
  locale: Locale;
  discardHref?: string;
  simulation?: SimulationState;
  /** Estado de la propuesta en la red; habilita "Firmar un rechazo" si está activa. */
  proposalStatus?: string;
}) {
  const { subject, findings } = report;
  const t = translator(locale);
  return (
    <>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {report.scenario === "demo" ? (
            <span className="etiqueta-demo" style={{ alignSelf: "flex-start" }}>{t("Escenario de demostración", "Demo scenario")}</span>
          ) : (
            <span className="etiqueta-demo" style={{ alignSelf: "flex-start" }}>{t("Leído de", "Read from")} {subject.cluster} {t("en el slot", "at slot")} {report.stateCapture.slot ?? t("desconocido", "unknown")}</span>
          )}
          <h1>{subject.title}</h1>
          <dl className="ficha">
            <div><dt>{t("Red", "Network")}</dt><dd>{subject.cluster}</dd></div>
            <div><dt>Multisig</dt><dd className="mono" title={subject.multisig}>{shortAddress(subject.multisig)}</dd></div>
            <div><dt>{t("Propuesta", "Proposal")}</dt><dd className="mono">{shortAddress(subject.proposal)}, {t("transacción", "transaction")} {subject.transactionIndex}</dd></div>
            <div><dt>{t("Política", "Policy")}</dt><dd>{report.policy.name}, {t("versión", "version")} {report.policy.version}</dd></div>
            <div><dt>{t("Motor", "Engine")}</dt><dd>{report.engineVersion}</dd></div>
          </dl>
          {simulation && <SimulationBand simulation={simulation} locale={locale} />}
        </div>

        <section aria-labelledby="veredicto" className={`veredicto v-${report.verdict}`}>
          <div className="veredicto-texto">
            <h2 id="veredicto" className="veredicto-titulo">
              <VerdictGlyph verdict={report.verdict} />
              {verdictLabel(report.verdict, locale)}
            </h2>
            <p style={{ fontSize: 18 }}>{report.summary}</p>
            <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
              {groupMessages(findings.filter((f) => f.status === "violation")).map(([msg, n]) => (
                <li key={msg}>{n > 1 ? `${msg} (${n} ${t("casos", "cases")})` : msg}</li>
              ))}
            </ul>
          </div>
          <div className="veredicto-acciones">
            {report.verdict === "POLICY_VIOLATION" && (
              <RejectButton
                multisig={subject.multisig}
                transactionIndex={subject.transactionIndex}
                reportId={report.id}
                disabledReason={rejectDisabledReason(report, locale, proposalStatus)}
                locale={locale}
              />
            )}
            <a className="boton boton-borde" href={discardHref}>{t("Descartar esta revisión", "Discard this review")}</a>
          </div>
        </section>

        <section aria-labelledby="capacidades" className="panel">
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h2 id="capacidades">{t("Quién podrá hacer qué", "Who will be able to do what")}</h2>
            <p style={{ color: "var(--texto-2)", fontSize: 15 }}>
              {t("Estado actual frente al estado que resulta de ejecutar la propuesta. Lo que cambia va subrayado.", "Current state versus the state after executing the proposal. What changes is underlined.")}
            </p>
          </div>
          <div className="tabla-caja">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("Capacidad", "Capability")}</th>
                  <th scope="col">{t("Hoy", "Today")}</th>
                  <th scope="col">{t("Después del cambio", "After the change")}</th>
                  <th scope="col">{t("Resultado", "Result")}</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f, i) => (
                  <tr key={`${f.ruleId}-${i}`}>
                    <th scope="row">{f.capability}</th>
                    <td>{f.before}</td>
                    <td className={f.before !== f.after ? "cambio" : undefined}>{f.after}</td>
                    <td><Estado status={f.status} locale={locale} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="dos-columnas">
          <section aria-labelledby="evidencia" className="panel">
            <h2 id="evidencia">{t("Evidencia", "Evidence")}</h2>
            {findings.map((f, i) => (
              <details key={`${f.ruleId}-ev-${i}`}>
                <summary>{f.capability}</summary>
                <p style={{ marginTop: 8, fontSize: 15 }}>{f.message}</p>
                <ul>
                  {f.evidence.map((e, j) => (
                    <li key={j}>
                      {e.kind === "decoded_instruction" && t("Instrucción decodificada: ", "Decoded instruction: ")}
                      {e.kind === "state_diff" && t("Diferencia de estado: ", "State difference: ")}
                      {e.kind === "simulated_operation" ? (
                        <>
                          {t("Operación simulada:", "Simulated operation:")} {e.description}{" "}
                          <span className={e.outcome === "accepted" ? "sim sim-aceptada" : "sim sim-rechazada"}>
                            {e.outcome === "accepted" ? t("Se ejecutó", "Executed") : `${t("Rechazada por Squads", "Rejected by Squads")}: ${e.rejectionCause}`}
                          </span>
                        </>
                      ) : (
                        <span className="mono">{e.description}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </section>

          <section aria-labelledby="cobertura" className="panel">
            <h2 id="cobertura">{t("Cobertura y límites", "Coverage and limits")}</h2>
            <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 8, fontSize: 15 }}>
              {report.coverage.limitations.map((l) => <li key={l}>{l}</li>)}
              {report.stateCapture.accounts.map((a) => (
                <li key={a.address}>
                  {t("Cuenta", "Account")} <span className="mono">{shortAddress(a.address)}</span>
                  {a.sha256 ? <>, sha256 <span className="mono">{a.sha256.slice(0, 16)}…</span></> : t(", sin datos", ", no data")}
                </li>
              ))}
              {report.coverage.unsupported.map((u) => <li key={u}>{t("Sin interpretar", "Not interpreted")}: {u}</li>)}
              <li>
                {report.stateCapture.consistent ? t("Estado leído en un contexto consistente", "State read in one consistent context") : t("Estado leído en contextos distintos", "State read in different contexts")}
                {report.stateCapture.slot !== null ? `, slot ${report.stateCapture.slot}` : t(", slot pendiente de registrar", ", slot not recorded yet")}.
              </li>
            </ul>
          </section>
        </div>
    </>
  );
}

/** Agrupa mensajes idénticos para que el resumen no repita la misma regla. */
function groupMessages(list: { message: string }[]): [string, number][] {
  const m = new Map<string, number>();
  for (const f of list) m.set(f.message, (m.get(f.message) ?? 0) + 1);
  return [...m.entries()];
}

/** Estado de la simulación en un fork: icono + texto + borde, nunca solo color. */
function SimulationBand({ simulation, locale }: { simulation: SimulationState; locale: Locale }) {
  const t = translator(locale);
  switch (simulation.state) {
    case "available":
      return (
        <div className="banda-sim">
          <p>{t("Este informe sale de decodificar la propuesta. Para comprobarlo con operaciones reales, ejecútala en un fork de la red con firmantes de prueba.", "This report comes from decoding the proposal. To check it with real operations, execute it on a fork of the network with test signers.")}</p>
          <a className="boton boton-primario" href={simulation.href}>{t("Simular en un fork", "Simulate on a fork")}</a>
        </div>
      );
    case "running":
      return (
        <div className="banda-sim" role="status" aria-live="polite">
          <span className="sim-spinner" aria-hidden="true" />
          <p>{t("Simulando en un fork de la red: ejecutamos la propuesta y probamos umbral, demora y límites de gasto. Tarda menos de un minuto; el informe se actualiza solo.", "Simulating on a fork of the network: we execute the proposal and test the threshold, delay and spending limits. It takes under a minute; the report updates itself.")}</p>
        </div>
      );
    case "done":
      return (
        <div className="banda-sim banda-sim-lista" role="status">
          <p><b>{t("Simulación completada.", "Simulation complete.")}</b> {t("Las operaciones simuladas aparecen en la evidencia de cada capacidad.", "Simulated operations appear in the evidence of each capability.")}</p>
        </div>
      );
    case "failed":
      return (
        <div className="banda-sim banda-sim-fallo" role="alert">
          <p><b>{t("La simulación no terminó.", "The simulation did not finish.")}</b> {simulation.message} {t("El informe se basa solo en la decodificación.", "The report is based on decoding only.")}</p>
        </div>
      );
  }
}

/** Por qué no se puede firmar el rechazo desde aquí; undefined si se puede. */
function rejectDisabledReason(report: VerificationReport, locale: Locale, proposalStatus?: string): string | undefined {
  const t = translator(locale);
  if (report.scenario === "demo") return t("Escenario de demostración: no hay una propuesta real que rechazar.", "Demo scenario: there is no real proposal to reject.");
  if (report.subject.cluster !== "devnet") return t("En esta versión el rechazo se firma solo en devnet.", "In this version rejections are signed on devnet only.");
  if (proposalStatus !== "Active") {
    return t(
      `La propuesta está en estado ${proposalStatus ?? "desconocido"}; solo se puede rechazar una propuesta activa.`,
      `The proposal is ${proposalStatus ?? "unknown"}; only an active proposal can be rejected.`,
    );
  }
  return undefined;
}
