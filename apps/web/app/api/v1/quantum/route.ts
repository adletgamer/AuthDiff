import { NextResponse } from "next/server";
import { toCbom } from "@authdiff/verification";
import { MAX_MULTISIGS, parseAddresses, runQuantumAssessment } from "@/lib/quantum";

export const runtime = "nodejs";

/** GET /api/v1/quantum?cluster=devnet&multisigs=A,B — CBOM (CycloneDX 1.6). Solo datos públicos de la red. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const cluster = url.searchParams.get("cluster") === "mainnet-beta" ? "mainnet-beta" : "devnet";
  const addresses = parseAddresses(url.searchParams.get("multisigs") ?? "");
  if (addresses.length === 0 || addresses.length > MAX_MULTISIGS) {
    return NextResponse.json({ title: `Indica entre 1 y ${MAX_MULTISIGS} multisigs` }, { status: 400 });
  }
  const { assessments, errors } = await runQuantumAssessment(cluster, addresses);
  // Un inventario parcial se leería como completo.
  if (errors.length > 0) return NextResponse.json({ title: "No se pudo leer todo", errors }, { status: 502 });
  if (assessments.some((a) => a.issues.some((i) => i.code === "limits-unknown"))) {
    return NextResponse.json({ title: "No se pudieron leer los límites de gasto; el inventario quedaría incompleto" }, { status: 502 });
  }
  const bom = toCbom(assessments, { timestamp: new Date().toISOString(), serialNumber: `urn:uuid:${crypto.randomUUID()}` });
  return new NextResponse(JSON.stringify(bom, null, 2), {
    headers: {
      "content-type": "application/vnd.cyclonedx+json",
      "content-disposition": 'attachment; filename="authdiff-cbom.json"',
    },
  });
}
