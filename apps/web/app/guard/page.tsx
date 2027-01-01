import type { Metadata } from "next";
import { Connection, PublicKey } from "@solana/web3.js";
import { shortAddress } from "@authdiff/verification";
import { Cabecera, Glyph } from "../components";
import { DEVNET_RUN, GUARD_PROGRAM_ID, SURFPOOL_CASES, type GuardCase } from "@/lib/guard-results";
import { getTranslator } from "@/lib/i18n";
import type { Locale } from "@/lib/locale";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslator();
  return { title: t("Guard on-chain · AuthDiff", "On-chain guard · AuthDiff") };
}

const RPC = process.env.SOLANA_RPC_DEVNET ?? "https://api.devnet.solana.com";
const explorer = (kind: "address" | "tx", id: string) => `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;

async function programState(): Promise<{ deployed: boolean; slot: number | null; error?: boolean }> {
  try {
    const res = await new Connection(RPC, "confirmed").getAccountInfoAndContext(new PublicKey(GUARD_PROGRAM_ID));
    return { deployed: !!res.value?.executable, slot: res.context.slot };
  } catch {
    return { deployed: false, slot: null, error: true };
  }
}

function Resultado({ c, locale }: { c: GuardCase; locale: Locale }) {
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  return c.outcome === "accepted" ? (
    <span className="estado estado-pass"><Glyph kind="pass" size={18} />{t("Aceptado", "Accepted")}</span>
  ) : (
    <span className="estado estado-violation"><Glyph kind="violation" size={18} />{t("Rechazado", "Rejected")}: <span className="mono">{c.rejectionCause}</span></span>
  );
}

export default async function Guard() {
  const state = await programState();
  const { locale, t } = await getTranslator();
  const run = DEVNET_RUN;
  const cases = run?.cases ?? SURFPOOL_CASES;

  return (
    <>
      <Cabecera actual="guard" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1>{t("El guard: la política, aplicada on-chain", "The guard: your policy, enforced on-chain")}</h1>
          <p style={{ maxWidth: 720, color: "var(--texto-2)" }}>
            <span className="mono">authdiff-guard</span> {t("es un programa Anchor que se convierte en el", "is an Anchor program that becomes the")} <span className="mono">config_authority</span> {t("de un multisig de Squads. Desde ese momento, un cambio de umbral o de demora solo se aplica si lo aprobaron los votantes actuales", "of a Squads multisig. From then on, a threshold or delay change only applies if the current voters approved it")} <b>{t("y", "and")}</b> {t("cumple la política. Lo que AuthDiff advierte antes de firmar, el guard lo hace cumplir.", "it meets the policy. What AuthDiff warns about before signing, the guard enforces.")}
          </p>
        </div>

        <section aria-labelledby="estado" className="panel">
          <h2 id="estado">{t("Estado en devnet", "Status on devnet")}</h2>
          <dl className="ficha">
            <div><dt>{t("Programa", "Program")}</dt><dd className="mono"><a href={explorer("address", GUARD_PROGRAM_ID)} target="_blank" rel="noreferrer">{shortAddress(GUARD_PROGRAM_ID)}</a></dd></div>
            <div>
              <dt>{t("Despliegue", "Deployment")}</dt>
              <dd>
                {state.error
                  ? t("No pudimos consultar devnet ahora.", "We could not query devnet right now.")
                  : state.deployed
                    ? t(`Desplegado (leído en el slot ${state.slot})`, `Deployed (read at slot ${state.slot})`)
                    : t("Aún no desplegado en devnet: probado en Surfpool, un fork de devnet", "Not deployed on devnet yet: tested on Surfpool, a devnet fork")}
              </dd>
            </div>
            {run && (
              <>
                <div><dt>{t("Multisig de la demo", "Demo multisig")}</dt><dd className="mono"><a href={explorer("address", run.multisig)} target="_blank" rel="noreferrer">{shortAddress(run.multisig)}</a></dd></div>
                <div><dt>{t("Política", "Policy")}</dt><dd className="mono"><a href={explorer("address", run.policy)} target="_blank" rel="noreferrer">{shortAddress(run.policy)}</a></dd></div>
              </>
            )}
          </dl>
          <p style={{ fontSize: 15 }}>{t("Política de la demo: umbral mínimo de 3 firmas y demora entre 1 y 7 días.", "Demo policy: at least 3 signatures and a delay between 1 and 7 days.")}</p>
        </section>

        <section aria-labelledby="casos" className="panel">
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h2 id="casos">{t("Qué deja pasar y qué no", "What it lets through and what it does not")}</h2>
            <p style={{ color: "var(--texto-2)", fontSize: 15 }}>
              {run
                ? t(
                    `Ejecutado en devnet el ${new Date(run.createdAt).toLocaleString("es-PE", { timeZone: "America/Lima" })}. Cada caso enlaza su transacción.`,
                    `Run on devnet on ${new Date(run.createdAt).toLocaleString("en-US", { timeZone: "America/Lima" })}. Each case links its transaction.`,
                  )
                : t("Resultados de la corrida en Surfpool (fork de devnet). Al desplegar en devnet, esta tabla muestra las transacciones reales.", "Results from the Surfpool run (a devnet fork). Once deployed on devnet, this table shows the real transactions.")}
            </p>
          </div>
          <div className="tabla-caja">
            <table>
              <thead>
                <tr><th scope="col">{t("Caso", "Case")}</th><th scope="col">{t("Intento", "Attempt")}</th><th scope="col">{t("Resultado", "Result")}</th></tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">{c.id}</th>
                    <td>
                      {t(c.description, c.descriptionEn)}
                      {c.signature && (
                        <> · <a href={explorer("tx", c.signature)} target="_blank" rel="noreferrer">{t("transacción", "transaction")}</a></>
                      )}
                    </td>
                    <td><Resultado c={c} locale={locale} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="nota">
            {t("E y F son los intentos de saltarse el guard: Squads los rechaza porque el multisig es controlado y su autoridad es el PDA del guard.", "E and F are attempts to bypass the guard: Squads rejects them because the multisig is controlled and its authority is the guard PDA.")}
          </p>
        </section>
      </main>
    </>
  );
}
