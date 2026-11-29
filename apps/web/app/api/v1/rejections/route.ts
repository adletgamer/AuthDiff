import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { PrepareRejectRequest } from "@authdiff/api-contracts";
import { prepareReject, RejectNotAllowedError } from "@authdiff/squads-adapter";

export const runtime = "nodejs";

const RPC = process.env.SOLANA_RPC_DEVNET ?? "https://api.devnet.solana.com";

/**
 * POST /api/v1/rejections — devuelve la transacción `proposal_reject` sin firmar.
 * La firma la hace la wallet del miembro en su navegador; el servidor nunca ve llaves.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ title: "El cuerpo debe ser JSON" }, { status: 400 });
  }
  const parsed = PrepareRejectRequest.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ title: "Solicitud inválida", detail: "Solo se puede rechazar en devnet, con direcciones base58 válidas." }, { status: 422 });
  }
  const { multisigAddress, transactionIndex, member, reportId } = parsed.data;
  try {
    const prepared = await prepareReject(new Connection(RPC, "confirmed"), {
      multisig: multisigAddress,
      transactionIndex,
      member,
      memo: reportId ? `AuthDiff POLICY_VIOLATION ${reportId}` : "AuthDiff POLICY_VIOLATION",
    });
    return NextResponse.json(prepared);
  } catch (e) {
    if (e instanceof RejectNotAllowedError) return NextResponse.json({ title: "No se puede rechazar", detail: e.message }, { status: 409 });
    console.error("prepare reject", e);
    return NextResponse.json({ title: "Error al leer la red", detail: "El RPC no respondió. Reintenta." }, { status: 502 });
  }
}
