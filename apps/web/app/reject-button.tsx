"use client";

// Firma un rechazo en Squads con la wallet del miembro (Wallet Standard:
// Phantom, Solflare, Backpack…). El servidor arma la transacción sin firmar y
// comprueba que la propuesta siga activa; la wallet solo firma y envía.
import { useState } from "react";
import { getWallets } from "@wallet-standard/app";

type Props = {
  multisig: string;
  transactionIndex: string;
  reportId: string;
  /** Motivo por el que no se puede firmar aquí (demo, otra red, propuesta no activa). */
  disabledReason?: string;
};

type Phase =
  | { kind: "idle" }
  | { kind: "choosing"; wallets: WalletLike[] }
  | { kind: "working"; step: string }
  | { kind: "sent"; signature: string }
  | { kind: "error"; message: string };

type Account = { address: string; chains: readonly string[] };
type WalletLike = {
  name: string;
  icon: string;
  chains: readonly string[];
  accounts: readonly Account[];
  features: Record<string, unknown>;
};
type ConnectFeature = { connect: () => Promise<{ accounts: readonly Account[] }> };
type SignAndSendFeature = {
  signAndSendTransaction: (input: { account: Account; chain: string; transaction: Uint8Array }) => Promise<readonly { signature: Uint8Array }[]>;
};

const CHAIN = "solana:devnet";

function eligibleWallets(): WalletLike[] {
  return (getWallets().get() as unknown as WalletLike[]).filter(
    (w) => "standard:connect" in w.features && "solana:signAndSendTransaction" in w.features,
  );
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

export function RejectButton({ multisig, transactionIndex, reportId, disabledReason }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  if (disabledReason) {
    return (
      <>
        <button type="button" className="boton boton-claro" aria-disabled="true" aria-describedby="firmar-nota">
          Firmar un rechazo en Squads
        </button>
        <p className="nota" id="firmar-nota">{disabledReason}</p>
      </>
    );
  }

  async function reject(wallet: WalletLike) {
    try {
      setPhase({ kind: "working", step: `Conectando ${wallet.name}…` });
      const { accounts } = await (wallet.features["standard:connect"] as ConnectFeature).connect();
      const account = accounts.find((a) => a.chains.includes(CHAIN)) ?? accounts[0];
      if (!account) throw new Error("La wallet no compartió ninguna cuenta.");

      setPhase({ kind: "working", step: "Comprobando que la propuesta siga activa…" });
      const res = await fetch("/api/v1/rejections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cluster: "devnet", multisigAddress: multisig, transactionIndex, member: account.address, reportId }),
      });
      const body = (await res.json()) as { transaction?: string; detail?: string };
      if (!res.ok || !body.transaction) throw new Error(body.detail ?? "No se pudo preparar el rechazo.");

      setPhase({ kind: "working", step: "Firma el rechazo en tu wallet…" });
      const transaction = Uint8Array.from(atob(body.transaction), (c) => c.charCodeAt(0));
      const [out] = await (wallet.features["solana:signAndSendTransaction"] as SignAndSendFeature).signAndSendTransaction({
        account,
        chain: CHAIN,
        transaction,
      });
      if (!out) throw new Error("La wallet no devolvió la firma.");
      setPhase({ kind: "sent", signature: base58(out.signature) });
    } catch (e) {
      const message = e instanceof Error ? e.message : "No se pudo firmar.";
      setPhase({ kind: "error", message: /reject|denied|cancel/i.test(message) ? "Cancelaste la firma en la wallet." : message });
    }
  }

  function start() {
    const wallets = eligibleWallets();
    if (wallets.length === 0) {
      setPhase({ kind: "error", message: "No encontramos una wallet de Solana compatible en este navegador (Phantom, Solflare o Backpack)." });
    } else if (wallets.length === 1) {
      void reject(wallets[0]!);
    } else {
      setPhase({ kind: "choosing", wallets });
    }
  }

  return (
    <>
      {phase.kind !== "sent" && (
        <button
          type="button"
          className="boton boton-claro"
          onClick={start}
          disabled={phase.kind === "working"}
          aria-describedby="firmar-nota"
        >
          {phase.kind === "working" ? phase.step : "Firmar un rechazo en Squads"}
        </button>
      )}
      {phase.kind === "choosing" && (
        <div className="elegir-wallet" role="group" aria-label="Elige una wallet">
          {phase.wallets.map((w) => (
            <button key={w.name} type="button" className="boton boton-borde" onClick={() => void reject(w)}>
              {w.name}
            </button>
          ))}
        </div>
      )}
      <p className="nota" id="firmar-nota" role={phase.kind === "error" ? "alert" : undefined} aria-live="polite">
        {phase.kind === "sent" ? (
          <>
            Rechazo enviado a devnet.{" "}
            <a href={`https://explorer.solana.com/tx/${phase.signature}?cluster=devnet`} target="_blank" rel="noreferrer">
              Ver la transacción
            </a>
          </>
        ) : phase.kind === "error" ? (
          phase.message
        ) : (
          "Acción de gobernanza en devnet: tu wallet de miembro vota en contra de la propuesta."
        )}
      </p>
    </>
  );
}
