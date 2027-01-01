import { notFound } from "next/navigation";
import { Cabecera } from "../../components";
import { ReportView } from "../../report-view";
import { findReport } from "../../reports";
import { getLocale } from "@/lib/i18n";

export default async function RevisionPropuesta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const locale = await getLocale();
  const report = findReport(id, locale);
  if (!report) notFound();
  return (
    <>
      <Cabecera actual="propuestas" />
      <main className="contenedor">
        <ReportView report={report} locale={locale} />
      </main>
    </>
  );
}
