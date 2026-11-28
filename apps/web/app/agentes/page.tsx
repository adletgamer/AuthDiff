import { formatAmount, formatPeriod, shortAddress, toToolResult, TOKENS } from "@authdiff/verification";
import { Cabecera, Estado, VERDICT_LABEL, VerdictGlyph } from "../components";
import { findReport, scenarioFor } from "../reports";

const REPORT_ID = "rep_demo_agent";

export default function Agentes() {
  const report = findReport(REPORT_ID)!;
  const scenario = scenarioFor(REPORT_ID)!;
  const action = scenario.actions.find((a) => a.kind === "AddSpendingLimit");
  const limit = action && action.kind === "AddSpendingLimit" ? action.spendingLimit : null;
  const token = limit ? TOKENS[limit.mint] : undefined;
  const tool = toToolResult(report);
  const finding = report.findings.find((f) => f.ruleId === "spending_limits");

  return (
    <>
      <Cabecera actual="agentes" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span className="etiqueta-demo" style={{ alignSelf: "flex-start" }}>Escenario de demostración</span>
          <h1>Permisos para agentes</h1>
          <p style={{ maxWidth: 700, color: "var(--texto-2)" }}>
            Revisa qué podrá hacer un agente antes de darle un límite de gasto. Otros agentes pueden pedir la misma verificación por MCP.
          </p>
        </div>

        <div className="dos-columnas">
          <section aria-labelledby="solicitud" className="panel">
            <h2 id="solicitud">{report.subject.title}</h2>
            {limit && (
              <dl className="ficha">
                <div><dt>Quién lo usa</dt><dd className="mono">{limit.members.map(shortAddress).join(", ")}</dd></div>
                <div><dt>Monto</dt><dd>{token ? formatAmount(limit.amount, token.decimals, token.symbol) : limit.amount}</dd></div>
                <div><dt>Periodo</dt><dd>{formatPeriod(limit.period)}</dd></div>
                <div><dt>Destinos</dt><dd>{limit.destinations.length === 0 ? "Cualquiera" : limit.destinations.length}</dd></div>
              </dl>
            )}
            <div className={`veredicto v-${report.verdict}`} style={{ padding: 20 }}>
              <div className="veredicto-texto" style={{ flexBasis: "100%" }}>
                <h3 className="veredicto-titulo" style={{ fontSize: 24 }}>
                  <VerdictGlyph verdict={report.verdict} size={24} />
                  {VERDICT_LABEL[report.verdict]}
                </h3>
                <p>{report.summary}</p>
                {finding && <p>{finding.message}</p>}
                {finding && <p style={{ fontSize: 15 }}>Qué podría hacer el agente: {finding.after}.</p>}
              </div>
            </div>
            {finding && (
              <p style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 15 }}>
                Regla de límites de gasto: <Estado status={finding.status} />
              </p>
            )}
          </section>

          <section aria-labelledby="mcp" className="panel panel-oscuro">
            <h2 id="mcp">Lo que recibe otro agente</h2>
            <p style={{ fontSize: 15 }}>
              La herramienta MCP <span className="mono">get_report</span> devuelve este resumen, generado a partir del mismo informe que ves a la izquierda.
            </p>
            <pre className="codigo">{JSON.stringify(tool, null, 2)}</pre>
            <p className="nota">
              El cobro por consulta con x402 se añade después del núcleo, en el Sprint 3.
            </p>
          </section>
        </div>
      </main>
    </>
  );
}
