import type { VerificationReport } from "@authdiff/domain";
import { shortAddress } from "@authdiff/verification";
import { Estado, VERDICT_LABEL, VerdictGlyph } from "./components";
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
}: {
  report: VerificationReport;
  discardHref?: string;
  simulation?: SimulationState;
  /** Estado de la propuesta en la red; habilita "Firmar un rechazo" si está activa. */
  proposalStatus?: string;
}) {
  const { subject, findings } = report;
  return (
    <>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {report.scenario === "demo" ? (
            <span className="etiqueta-demo" style={{ alignSelf: "flex-start" }}>Escenario de demostración</span>
          ) : (
            <span className="etiqueta-demo" style={{ alignSelf: "flex-start" }}>Leído de {subject.cluster} en el slot {report.stateCapture.slot ?? "desconocido"}</span>
          )}
          <h1>{subject.title}</h1>
          <dl className="ficha">
            <div><dt>Red</dt><dd>{subject.cluster}</dd></div>
            <div><dt>Multisig</dt><dd className="mono" title={subject.multisig}>{shortAddress(subject.multisig)}</dd></div>
            <div><dt>Propuesta</dt><dd className="mono">{shortAddress(subject.proposal)}, transacción {subject.transactionIndex}</dd></div>
            <div><dt>Política</dt><dd>{report.policy.name}, versión {report.policy.version}</dd></div>
            <div><dt>Motor</dt><dd>{report.engineVersion}</dd></div>
          </dl>
          {simulation && <SimulationBand simulation={simulation} />}
        </div>

        <section aria-labelledby="veredicto" className={`veredicto v-${report.verdict}`}>
          <div className="veredicto-texto">
            <h2 id="veredicto" className="veredicto-titulo">
              <VerdictGlyph verdict={report.verdict} />
              {VERDICT_LABEL[report.verdict]}
            </h2>
            <p style={{ fontSize: 18 }}>{report.summary}</p>
            <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
              {groupMessages(findings.filter((f) => f.status === "violation")).map(([msg, n]) => (
                <li key={msg}>{n > 1 ? `${msg} (${n} casos)` : msg}</li>
              ))}
            </ul>
          </div>
          <div className="veredicto-acciones">
            {report.verdict === "POLICY_VIOLATION" && (
              <RejectButton
                multisig={subject.multisig}
                transactionIndex={subject.transactionIndex}
                reportId={report.id}
                disabledReason={rejectDisabledReason(report, proposalStatus)}
              />
            )}
            <a className="boton boton-borde" href={discardHref}>Descartar esta revisión</a>
          </div>
        </section>

        <section aria-labelledby="capacidades" className="panel">
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h2 id="capacidades">Quién podrá hacer qué</h2>
            <p style={{ color: "var(--texto-2)", fontSize: 15 }}>
              Estado actual frente al estado que resulta de ejecutar la propuesta. Lo que cambia va subrayado.
            </p>
          </div>
          <div className="tabla-caja">
            <table>
              <thead>
                <tr>
                  <th scope="col">Capacidad</th>
                  <th scope="col">Hoy</th>
                  <th scope="col">Después del cambio</th>
                  <th scope="col">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f, i) => (
                  <tr key={`${f.ruleId}-${i}`}>
                    <th scope="row">{f.capability}</th>
                    <td>{f.before}</td>
                    <td className={f.before !== f.after ? "cambio" : undefined}>{f.after}</td>
                    <td><Estado status={f.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="dos-columnas">
          <section aria-labelledby="evidencia" className="panel">
            <h2 id="evidencia">Evidencia</h2>
            {findings.map((f, i) => (
              <details key={`${f.ruleId}-ev-${i}`}>
                <summary>{f.capability}</summary>
                <p style={{ marginTop: 8, fontSize: 15 }}>{f.message}</p>
                <ul>
                  {f.evidence.map((e, j) => (
                    <li key={j}>
                      {e.kind === "decoded_instruction" && "Instrucción decodificada: "}
                      {e.kind === "state_diff" && "Diferencia de estado: "}
                      {e.kind === "simulated_operation" ? (
                        <>
                          Operación simulada: {e.description}{" "}
                          <span className={e.outcome === "accepted" ? "sim sim-aceptada" : "sim sim-rechazada"}>
                            {e.outcome === "accepted" ? "Se ejecutó" : `Rechazada por Squads: ${e.rejectionCause}`}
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
            <h2 id="cobertura">Cobertura y límites</h2>
            <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 8, fontSize: 15 }}>
              {report.coverage.limitations.map((l) => <li key={l}>{l}</li>)}
              {report.stateCapture.accounts.map((a) => (
                <li key={a.address}>
                  Cuenta <span className="mono">{shortAddress(a.address)}</span>
                  {a.sha256 ? <>, sha256 <span className="mono">{a.sha256.slice(0, 16)}…</span></> : ", sin datos"}
                </li>
              ))}
              {report.coverage.unsupported.map((u) => <li key={u}>Sin interpretar: {u}</li>)}
              <li>
                Estado leído {report.stateCapture.consistent ? "en un contexto consistente" : "en contextos distintos"}
                {report.stateCapture.slot !== null ? `, slot ${report.stateCapture.slot}` : ", slot pendiente de registrar"}.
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
function SimulationBand({ simulation }: { simulation: SimulationState }) {
  switch (simulation.state) {
    case "available":
      return (
        <div className="banda-sim">
          <p>Este informe sale de decodificar la propuesta. Para comprobarlo con operaciones reales, ejecútala en un fork de la red con firmantes de prueba.</p>
          <a className="boton boton-primario" href={simulation.href}>Simular en un fork</a>
        </div>
      );
    case "running":
      return (
        <div className="banda-sim" role="status" aria-live="polite">
          <span className="sim-spinner" aria-hidden="true" />
          <p>Simulando en un fork de la red: ejecutamos la propuesta y probamos umbral, demora y límites de gasto. Tarda menos de un minuto; el informe se actualiza solo.</p>
        </div>
      );
    case "done":
      return (
        <div className="banda-sim banda-sim-lista" role="status">
          <p><b>Simulación completada.</b> Las operaciones simuladas aparecen en la evidencia de cada capacidad.</p>
        </div>
      );
    case "failed":
      return (
        <div className="banda-sim banda-sim-fallo" role="alert">
          <p><b>La simulación no terminó.</b> {simulation.message} El informe se basa solo en la decodificación.</p>
        </div>
      );
  }
}

/** Por qué no se puede firmar el rechazo desde aquí; undefined si se puede. */
function rejectDisabledReason(report: VerificationReport, proposalStatus?: string): string | undefined {
  if (report.scenario === "demo") return "Escenario de demostración: no hay una propuesta real que rechazar.";
  if (report.subject.cluster !== "devnet") return "En esta versión el rechazo se firma solo en devnet.";
  if (proposalStatus !== "Active") {
    return `La propuesta está en estado ${proposalStatus ?? "desconocido"}; solo se puede rechazar una propuesta activa.`;
  }
  return undefined;
}
