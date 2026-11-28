import { notFound } from "next/navigation";
import { Cabecera } from "../../components";
import { ReportView } from "../../report-view";
import { REPORTS, findReport } from "../../reports";

export function generateStaticParams() {
  return REPORTS.map((r) => ({ id: r.id }));
}

export default async function RevisionPropuesta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const report = findReport(id);
  if (!report) notFound();
  return (
    <>
      <Cabecera actual="propuestas" />
      <main className="contenedor">
        <ReportView report={report} />
      </main>
    </>
  );
}
