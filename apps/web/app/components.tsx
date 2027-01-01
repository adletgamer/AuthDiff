import Link from "next/link";
import { Suspense } from "react";
import type { FindingStatus, Locale, Verdict } from "@authdiff/domain";
import { translator } from "@authdiff/verification";
import { getTranslator } from "@/lib/i18n";
import { LanguageSwitch } from "./language-switch";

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

export async function Cabecera({ actual }: { actual: "propuestas" | "agentes" | "verificar" | "guard" | "cuantico" }) {
  const { locale, t } = await getTranslator();
  return (
    <header className="cabecera">
      <div className="contenedor cabecera-fila">
        <Link href="/" className="marca">
          <Logo />
          AuthDiff
        </Link>
        <nav className="nav" aria-label={t("Principal", "Main")}>
          <Link href="/verificar" aria-current={actual === "verificar" ? "page" : undefined}>{t("Verificar", "Verify")}</Link>
          <Link href="/" aria-current={actual === "propuestas" ? "page" : undefined}>{t("Demostración", "Demo")}</Link>
          <Link href="/cuantico" aria-current={actual === "cuantico" ? "page" : undefined}>{t("Cuántico", "Quantum")}</Link>
          <Link href="/agentes" aria-current={actual === "agentes" ? "page" : undefined}>{t("Agentes", "Agents")}</Link>
          <Link href="/guard" aria-current={actual === "guard" ? "page" : undefined}>{t("Guard on-chain", "On-chain guard")}</Link>
        </nav>
        <span className="red">{t("Squads v4 en devnet y mainnet", "Squads v4 on devnet and mainnet")}</span>
        <Suspense fallback={null}>
          <LanguageSwitch locale={locale} />
        </Suspense>
      </div>
    </header>
  );
}

export function verdictLabel(verdict: Verdict, locale: Locale): string {
  const t = translator(locale);
  switch (verdict) {
    case "PASS":
      return t("Cumple las comprobaciones", "Passes the checks");
    case "POLICY_VIOLATION":
      return t("Incumple la política", "Breaks the policy");
    case "REVIEW_REQUIRED":
      return t("Requiere revisión", "Needs review");
    case "INCONCLUSIVE":
      return t("No concluyente", "Inconclusive");
  }
}

function statusLabel(status: FindingStatus, locale: Locale): string {
  const t = translator(locale);
  switch (status) {
    case "pass":
      return t("Cumple", "Passes");
    case "violation":
      return t("Incumple", "Breaks");
    case "review":
      return t("Revisar", "Review");
    case "inconclusive":
      return t("No concluyente", "Inconclusive");
  }
}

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

export function Estado({ status, locale }: { status: FindingStatus; locale: Locale }) {
  return (
    <span className={`estado estado-${status}`}>
      <Glyph kind={status} size={18} />
      {statusLabel(status, locale)}
    </span>
  );
}

export function EtiquetaVeredicto({ verdict, locale }: { verdict: Verdict; locale: Locale }) {
  return (
    <span className={`estado estado-${VERDICT_GLYPH[verdict]}`}>
      <Glyph kind={VERDICT_GLYPH[verdict]} size={18} />
      {verdictLabel(verdict, locale)}
    </span>
  );
}
