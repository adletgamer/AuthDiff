import Link from "next/link";
import { Cabecera, EtiquetaVeredicto } from "./components";
import { reportsFor } from "./reports";
import { getTranslator } from "@/lib/i18n";

export default async function Home() {
  const { locale, t } = await getTranslator();
  return (
    <>
      <Cabecera actual="propuestas" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1>{t("Propuestas por revisar", "Proposals to review")}</h1>
          <p style={{ maxWidth: 680, color: "var(--texto-2)" }}>
            {t("Antes de firmar, comprueba qué podrá hacer cada autoridad después del cambio y si respeta tu política.", "Before signing, check what each authority will be able to do after the change and whether it respects your policy.")}
          </p>
        </div>
        <ul className="lista-propuestas">
          {reportsFor(locale).map((r) => (
            <li key={r.id}>
              <Link href={`/propuestas/${r.id}`}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <h2 style={{ fontSize: 20 }}>{r.subject.title}</h2>
                  <p style={{ fontSize: 14, color: "var(--texto-2)" }}>
                    {t("Transacción", "Transaction")} {r.subject.transactionIndex} {t("del multisig", "of multisig")}{" "}
                    <span className="mono">{r.subject.multisig.slice(0, 4)}…{r.subject.multisig.slice(-4)}</span>
                  </p>
                </div>
                <EtiquetaVeredicto verdict={r.verdict} locale={locale} />
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
