import { NextResponse } from "next/server";
import { loadVerification } from "@/lib/db";
import { reevaluate } from "@/lib/verify";
import { resolveOrganization } from "@/lib/auth";

export const runtime = "nodejs";

/** GET /api/v1/verifications/{id}/report — solo para la organización dueña. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const orgId = await resolveOrganization(req);
  if (!orgId) return NextResponse.json({ title: "Falta una API key válida" }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ title: "Id inválido" }, { status: 400 });
  const loaded = await loadVerification(id, orgId, reevaluate);
  if (!loaded) return NextResponse.json({ title: "Informe no encontrado" }, { status: 404 });
  return NextResponse.json({ status: loaded.status, report: loaded.report });
}
