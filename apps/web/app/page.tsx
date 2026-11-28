import Link from "next/link";
import { Cabecera, EtiquetaVeredicto } from "./components";
import { REPORTS } from "./reports";

export default function Home() {
  return (
    <>
      <Cabecera actual="propuestas" />
      <main className="contenedor">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1>Propuestas por revisar</h1>
          <p style={{ maxWidth: 680, color: "var(--texto-2)" }}>
            Antes de firmar, comprueba qué podrá hacer cada autoridad después del cambio y si respeta tu política.
          </p>
        </div>
        <ul className="lista-propuestas">
          {REPORTS.map((r) => (
            <li key={r.id}>
              <Link href={`/propuestas/${r.id}`}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <h2 style={{ fontSize: 20 }}>{r.subject.title}</h2>
                  <p style={{ fontSize: 14, color: "var(--texto-2)" }}>
                    Transacción {r.subject.transactionIndex} del multisig{" "}
                    <span className="mono">{r.subject.multisig.slice(0, 4)}…{r.subject.multisig.slice(-4)}</span>
                  </p>
                </div>
                <EtiquetaVeredicto verdict={r.verdict} />
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
