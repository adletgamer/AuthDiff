import type { NextRequest } from "next/server";
import { DEMO_ORG_ID, organizationForApiKey } from "./db";

/** Organización de la solicitud: API key Bearer o, en modo demo público, la organización de demostración. */
export async function resolveOrganization(req: NextRequest | Request): Promise<string | null> {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return organizationForApiKey(auth.slice(7).trim());
  return process.env.AUTHDIFF_PUBLIC_DEMO === "1" ? DEMO_ORG_ID : null;
}
