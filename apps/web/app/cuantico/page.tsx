import type { Metadata } from "next";
import { formatAmount, shortAddress, translator, type QuantumAssessment } from "@authdiff/verification";
import { getTranslator } from "@/lib/i18n";
import type { Locale } from "@/lib/locale";
import { Cabecera } from "../components";
import { MAX_MULTISIGS, parseAddresses, runQuantumAssessment } from "@/lib/quantum";
import type { SupportedCluster } from "@/lib/verify";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t("Preparación cuántica · AuthDiff", "Quantum readiness · AuthDiff") };
}
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Search = { cluster?: string; multisigs?: string };

function labels(locale: Locale) {
  const t = translator(locale);
  return {
    t,
    kind: { ed25519: t("Llave Ed25519", "Ed25519 key"), program: t("Programa (sin verificar)", "Program (unverified)"), authdiff_guard: "authdiff-guard" },
    role: { initiate: t("inicia", "initiates"), vote: t("vota", "votes"), execute: t("ejecuta", "executes") } as Record<string, string>,
    rotate: { yes: t("Sí", "Yes"), no: "No", depends: t("Depende de un programa", "Depends on a program") },
    needed: (n: number | null) =>
      n === null ? t("No basta con llaves Ed25519", "Ed25519 keys are not enough") : n === 1 ? t("1 llave", "1 key") : t(`${n} llaves`, `${n} keys`),
  };
}

function Assessment({ a, tokens, locale }: { a: QuantumAssessment & { slot: number }; tokens: Record<string, { symbol: string; decimals: number }>; locale: Locale }) {
  const { t, kind, role, rotate, needed } = labels(locale);
  const unknownLimits = a.issues.some((i) => i.code === "limits-unknown");
  const headline = a.level === "exposed"
    ? a.weakest === 1
      ? t("Basta 1 llave para mover fondos o tomar el control", "1 key is enough to move funds or take control")
      : t(`Bastan ${a.weakest} llaves para mover fondos o tomar el control`, `${a.weakest} keys are enough to move funds or take control`)
    : t("No se puede determinar", "Cannot be determined");
  return (
    <section className={`panel ${a.level === "exposed" ? "v-REVIEW_REQUIRED" : "v-INCONCLUSIVE"}`}>
      <h2>{headline}</h2>
      <p className="mono" style={{ overflowWrap: "anywhere" }}>{a.multisig}</p>
      <div className="tabla-caja tabla-ajustada">
        <table>
          <tbody>
            <tr><th scope="row">{t("Por propuesta (umbral", "Through a proposal (threshold")} {a.threshold})</th><td>{needed(a.keysNeeded.proposal)}</td></tr>
            <tr><th scope="row">{t("Por límite de gasto, sin propuesta", "Through a spending limit, no proposal")}</th><td>{unknownLimits ? t("No se pudo leer", "Could not be read") : a.keysNeeded.spendingLimit === null ? t("No hay", "None") : needed(1)}</td></tr>
            <tr><th scope="row">{t("Por la autoridad de configuración", "Through the config authority")}</th><td>{a.keysNeeded.configAuthority === null ? t("No aplica", "Not applicable") : needed(1)}</td></tr>
            {Object.entries(a.oneKeyAmounts).map(([mint, amount]) => (
              <tr key={mint}>
                <th scope="row">{t("Con una sola llave sale, por periodo", "One key alone can move, per period")}</th>
                <td>{tokens[mint] ? formatAmount(amount, tokens[mint].decimals, tokens[mint].symbol, locale) : t(`${amount} unidades de ${shortAddress(mint)}`, `${amount} units of ${shortAddress(mint)}`)}</td>
              </tr>
            ))}
            <tr><th scope="row">{t("¿Puede rotar sus firmantes hoy?", "Can it rotate its signers today?")}</th><td>{rotate[a.canRotate]}</td></tr>
          </tbody>
        </table>
      </div>

      {a.issues.length > 0 && (
        <>
          <h3>{t("Qué lo frena", "What holds it back")}</h3>
          <ul>{a.issues.map((i) => <li key={i.code}>{i.message}</li>)}</ul>
        </>
      )}

      <h3>{t("Orden de trabajo", "Work plan")}</h3>
      <ol>{a.plan.map((step) => <li key={step}>{step}</li>)}</ol>

      <details>
        <summary>{t("Inventario de firmantes", "Signer inventory")} ({a.keys.length})</summary>
        <div className="tabla-caja tabla-ajustada">
          <table>
            <thead><tr><th>{t("Dirección", "Address")}</th><th>{t("Tipo", "Type")}</th><th>{t("Puede", "Can")}</th></tr></thead>
            <tbody>
              {a.keys.map((k) => (
                <tr key={k.address}>
                  <th scope="row" className="mono" title={k.address}>{shortAddress(k.address)}</th>
                  <td>{kind[k.kind]}</td>
                  <td>{[
                    ...k.permissions.map((p) => role[p] ?? p),
                    ...(k.limits > 0 ? [t(`${k.limits} límite(s)`, `${k.limits} limit(s)`)] : []),
                    ...(k.isConfigAuthority ? [t("configura", "configures")] : []),
                  ].join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="nota">{t("Leído en el slot", "Read at slot")} {a.slot}.</p>
    </section>
  );
}

export default async function Cuantico({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const { locale } = await getTranslator();
  const { t, kind } = labels(locale);
  const cluster: SupportedCluster = search.cluster === "mainnet-beta" ? "mainnet-beta" : "devnet";
  const addresses = parseAddresses(search.multisigs ?? "");
  const result = addresses.length > 0 ? await runQuantumAssessment(cluster, addresses, locale) : null;
  const cbom = `/api/v1/quantum?${new URLSearchParams({ cluster, multisigs: addresses.join(",") })}`;

  return (
    <>
      <Cabecera actual="cuantico" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1>{t("Preparación cuántica de tus multisigs", "Quantum readiness of your multisigs")}</h1>
          <p style={{ maxWidth: 700, color: "var(--texto-2)" }}>
            {t("Cuántas llaves habría que romper para mover fondos, qué impide cambiarlas y en qué orden hacerlo. Hoy no existe una computadora cuántica capaz de romper Ed25519; la misma cuenta vale para llaves robadas.", "How many keys would have to be broken to move funds, what stops you from replacing them and in which order to do it. No quantum computer can break Ed25519 today; the same count applies to stolen keys.")}
          </p>
        </div>

        <form className="panel formulario" action="/cuantico" method="get">
          <div className="campo">
            <label htmlFor="cluster">{t("Red", "Network")}</label>
            <select id="cluster" name="cluster" defaultValue={cluster}>
              <option value="devnet">devnet</option>
              <option value="mainnet-beta">{t("mainnet-beta (solo lectura)", "mainnet-beta (read only)")}</option>
            </select>
          </div>
          <div className="campo campo-ancho">
            <label htmlFor="multisigs">{t(`Direcciones de multisig (hasta ${MAX_MULTISIGS}, una por línea)`, `Multisig addresses (up to ${MAX_MULTISIGS}, one per line)`)}</label>
            <textarea id="multisigs" name="multisigs" className="mono" rows={4} required defaultValue={addresses.join("\n")} spellCheck={false} />
          </div>
          <button type="submit" className="boton boton-primario">{t("Diagnosticar", "Assess")}</button>
        </form>

        {addresses.length > MAX_MULTISIGS && (
          <div role="alert" className="panel v-REVIEW_REQUIRED"><p>{t(`Solo se analizan las primeras ${MAX_MULTISIGS} direcciones.`, `Only the first ${MAX_MULTISIGS} addresses are analysed.`)}</p></div>
        )}
        {result?.errors.map((e) => (
          <div key={e.address} role="alert" className="panel v-REVIEW_REQUIRED">
            <p><b>{t("No se pudo leer", "Could not read")}</b> <span className="mono">{e.address}</span>. {e.message}</p>
          </div>
        ))}

        {result && result.shared.length > 0 && (
          <section className="panel">
            <h2>{t("Empieza por las llaves compartidas", "Start with the shared keys")}</h2>
            <ul>
              {result.shared.map((s) => (
                <li key={s.address}>
                  <span className="mono">{shortAddress(s.address)}</span> ({kind[s.kind]}) {t("está en", "is in")} {s.multisigs.length} multisigs.
                </li>
              ))}
            </ul>
          </section>
        )}

        {result?.assessments.map((a) => <Assessment key={a.multisig} a={a} tokens={result.tokens} locale={locale} />)}

        {result && result.assessments.length > 0 && result.errors.length === 0 && (
          <p><a href={cbom}>{t("Descargar el inventario criptográfico (CBOM, CycloneDX 1.6)", "Download the cryptographic inventory (CBOM, CycloneDX 1.6)")}</a></p>
        )}
      </main>
    </>
  );
}
