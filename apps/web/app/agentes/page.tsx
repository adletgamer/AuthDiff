import { formatAmount, formatPeriod, shortAddress, toToolResult, TOKENS } from "@authdiff/verification";
import { Cabecera, Estado, VerdictGlyph, verdictLabel } from "../components";
import { findReport, scenarioFor } from "../reports";
import { getTranslator } from "@/lib/i18n";

const REPORT_ID = "rep_demo_agent";
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://authdiff.vercel.app";

export default async function Agentes() {
  const { locale, t } = await getTranslator();
  const report = findReport(REPORT_ID, locale)!;
  const scenario = scenarioFor(REPORT_ID, locale)!;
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
          <span className="etiqueta-demo" style={{ alignSelf: "flex-start" }}>{t("Escenario de demostración", "Demo scenario")}</span>
          <h1>{t("Permisos para agentes", "Permissions for agents")}</h1>
          <p style={{ maxWidth: 700, color: "var(--texto-2)" }}>
            {t("Revisa qué podrá hacer un agente antes de darle un límite de gasto. Otros agentes pueden pedir la misma verificación por MCP.", "Check what an agent will be able to do before giving it a spending limit. Other agents can request the same check over MCP.")}
          </p>
        </div>

        <div className="dos-columnas">
          <section aria-labelledby="solicitud" className="panel">
            <h2 id="solicitud">{report.subject.title}</h2>
            {limit && (
              <dl className="ficha">
                <div><dt>{t("Quién lo usa", "Who uses it")}</dt><dd className="mono">{limit.members.map(shortAddress).join(", ")}</dd></div>
                <div><dt>{t("Monto", "Amount")}</dt><dd>{token ? formatAmount(limit.amount, token.decimals, token.symbol, locale) : limit.amount}</dd></div>
                <div><dt>{t("Periodo", "Period")}</dt><dd>{formatPeriod(limit.period, locale)}</dd></div>
                <div><dt>{t("Destinos", "Destinations")}</dt><dd>{limit.destinations.length === 0 ? t("Cualquiera", "Any") : limit.destinations.length}</dd></div>
              </dl>
            )}
            <div className={`veredicto v-${report.verdict}`} style={{ padding: 20 }}>
              <div className="veredicto-texto" style={{ flexBasis: "100%" }}>
                <h3 className="veredicto-titulo" style={{ fontSize: 24 }}>
                  <VerdictGlyph verdict={report.verdict} size={24} />
                  {verdictLabel(report.verdict, locale)}
                </h3>
                <p>{report.summary}</p>
                {finding && <p>{finding.message}</p>}
                {finding && <p style={{ fontSize: 15 }}>{t("Qué podría hacer el agente", "What the agent could do")}: {finding.after}.</p>}
              </div>
            </div>
            {finding && (
              <p style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 15 }}>
                {t("Regla de límites de gasto:", "Spending limit rule:")} <Estado status={finding.status} locale={locale} />
              </p>
            )}
          </section>

          <section aria-labelledby="mcp" className="panel panel-oscuro">
            <h2 id="mcp">{t("Lo que recibe otro agente", "What another agent receives")}</h2>
            <p style={{ fontSize: 15 }}>
              {t("La herramienta MCP", "The MCP tool")} <span className="mono">get_report</span> {t("devuelve este resumen, generado a partir del mismo informe que ves a la izquierda.", "returns this summary, generated from the same report you see on the left.")}
            </p>
            <pre className="codigo">{JSON.stringify(tool, null, 2)}</pre>
            <h3 style={{ fontSize: 18, marginTop: 8 }}>{t("Conecta tu agente", "Connect your agent")}</h3>
            <p style={{ fontSize: 15 }}>
              {t("El servidor MCP usa Streamable HTTP. Añádelo a tu cliente (Claude, Cursor u otro compatible) con esta URL:", "The MCP server uses Streamable HTTP. Add it to your client (Claude, Cursor or another compatible one) with this URL:")}
            </p>
            <pre className="codigo">{JSON.stringify({ mcpServers: { authdiff: { url: `${SITE}/api/mcp${locale === "en" ? "?lang=en" : ""}` } } }, null, 2)}</pre>
            <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6, fontSize: 15 }}>
              <li><span className="mono">verify_proposal</span>: {t("verifica una propuesta real de devnet o mainnet; con", "verifies a real devnet or mainnet proposal; with")} <span className="mono">simulate: true</span> {t("además la ejecuta en un fork.", "it also executes it on a fork.")}</li>
              <li><span className="mono">get_report</span>: {t("recupera un informe guardado por su id.", "retrieves a saved report by its id.")}</li>
              <li><span className="mono">get_policy</span>: {t("muestra las reglas con las que se evalúa.", "shows the rules used for the evaluation.")}</li>
            </ul>
            <p className="nota">{t("El veredicto lo decide el motor de reglas, no un modelo: el mismo informe para la web y para los agentes.", "The rules engine decides the verdict, not a model: the same report for the web and for agents.")}</p>
          </section>
        </div>
      </main>
    </>
  );
}
