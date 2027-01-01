import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { PrepareRejectRequest } from "@authdiff/api-contracts";
import { prepareReject, RejectNotAllowedError } from "@authdiff/squads-adapter";
import { getTranslator } from "@/lib/i18n";

export const runtime = "nodejs";

const RPC = process.env.SOLANA_RPC_DEVNET ?? "https://api.devnet.solana.com";

/**
 * POST /api/v1/rejections — devuelve la transacción `proposal_reject` sin firmar.
 * La firma la hace la wallet del miembro en su navegador; el servidor nunca ve llaves.
 */
export async function POST(req: Request) {
  const { locale, t } = await getTranslator();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ title: t("El cuerpo debe ser JSON", "The body must be JSON") }, { status: 400 });
  }
  const parsed = PrepareRejectRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ title: t("Solicitud inválida", "Invalid request"), detail: t("Solo se puede rechazar en devnet, con direcciones base58 válidas.", "Rejections are only possible on devnet, with valid base58 addresses.") }, { status: 422 });
  }
  const { multisigAddress, transactionIndex, member, reportId } = parsed.data;
  try {
    const prepared = await prepareReject(new Connection(RPC, "confirmed"), {
      multisig: multisigAddress,
      transactionIndex,
      member,
      memo: reportId ? `AuthDiff POLICY_VIOLATION ${reportId}` : "AuthDiff POLICY_VIOLATION",
    }, locale);
    return NextResponse.json(prepared);
  } catch (e) {
    if (e instanceof RejectNotAllowedError) return NextResponse.json({ title: t("No se puede rechazar", "Cannot reject"), detail: e.message }, { status: 409 });
    console.error("prepare reject", e);
    return NextResponse.json({ title: t("Error al leer la red", "Error reading the network"), detail: t("El RPC no respondió. Reintenta.", "The RPC did not respond. Try again.") }, { status: 502 });
  }
}
