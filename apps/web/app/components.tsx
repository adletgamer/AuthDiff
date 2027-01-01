import Link from "next/link";
import type { FindingStatus, Verdict } from "@authdiff/domain";

/** Símbolo: dos estados superpuestos. Trazos gruesos para leerse a 16–24 px. */
export function Logo({ size = 28, mono = false }: { size?: number; mono?: boolean }) {
  const fill = mono ? "var(--pizarra)" : "var(--indigo)";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1.75" y="1.75" width="13" height="13" rx="2" fill="none" stroke="var(--pizarra)" strokeWidth="2.5" />
      <path d="M9.5 9.5h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2z M9.5 9.5v5.5h5.5V9.5z" fill={fill} fillRule="evenodd" />
    </svg>
  );
}

export function Cabecera({ actual }: { actual: "propuestas" | "agentes" | "verificar" | "guard" | "cuantico" }) {
  return (
    <header className="cabecera">
      <div className="contenedor cabecera-fila">
        <Link href="/" className="marca">
          <Logo />
          AuthDiff
        </Link>
        <nav className="nav" aria-label="Principal">
          <Link href="/verificar" aria-current={actual === "verificar" ? "page" : undefined}>Verificar</Link>
          <Link href="/" aria-current={actual === "propuestas" ? "page" : undefined}>Demostración</Link>
          <Link href="/cuantico" aria-current={actual === "cuantico" ? "page" : undefined}>Cuántico</Link>
          <Link href="/agentes" aria-current={actual === "agentes" ? "page" : undefined}>Agentes</Link>
          <Link href="/guard" aria-current={actual === "guard" ? "page" : undefined}>Guard on-chain</Link>
        </nav>
        <span className="red">Squads v4 en devnet y mainnet</span>
      </div>
    </header>
  );
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  PASS: "Cumple las comprobaciones",
  POLICY_VIOLATION: "Incumple la política",
  REVIEW_REQUIRED: "Requiere revisión",
  INCONCLUSIVE: "No concluyente",
};

const STATUS_LABEL: Record<FindingStatus, string> = {
  pass: "Cumple",
  violation: "Incumple",
  review: "Revisar",
  inconclusive: "No concluyente",
};

export function Glyph({ kind, size }: { kind: FindingStatus; size: number }) {
  const common = { width: size, height: size, viewBox: "0 0 20 20", "aria-hidden": true as const };
  const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (kind) {
    case "pass":
      return <svg {...common}><path d="M4 10.5 8 14.5 16 5.5" {...stroke} /></svg>;
    case "violation":
      return <svg {...common}><path d="M5 5 15 15M15 5 5 15" {...stroke} /></svg>;
    case "review":
      return <svg {...common}><path d="M10 4v7M10 15v.5" {...stroke} /></svg>;
    case "inconclusive":
      return <svg {...common}><path d="M7.2 7.2a2.9 2.9 0 1 1 4 2.7c-.8.4-1.2 1-1.2 1.8v.6M10 15.5v.2" {...stroke} /></svg>;
  }
}

const VERDICT_GLYPH: Record<Verdict, FindingStatus> = {
  PASS: "pass",
  POLICY_VIOLATION: "violation",
  REVIEW_REQUIRED: "review",
  INCONCLUSIVE: "inconclusive",
};

export function VerdictGlyph({ verdict, size = 30 }: { verdict: Verdict; size?: number }) {
  return <Glyph kind={VERDICT_GLYPH[verdict]} size={size} />;
}

export function Estado({ status }: { status: FindingStatus }) {
  return (
    <span className={`estado estado-${status}`}>
      <Glyph kind={status} size={18} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function EtiquetaVeredicto({ verdict }: { verdict: Verdict }) {
  return (
    <span className={`estado estado-${VERDICT_GLYPH[verdict]}`}>
      <Glyph kind={VERDICT_GLYPH[verdict]} size={18} />
      {VERDICT_LABEL[verdict]}
    </span>
  );
}
