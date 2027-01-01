"use client";

// Firma un rechazo en Squads con la wallet del miembro (Wallet Standard:
// Phantom, Solflare, Backpack…). El servidor arma la transacción sin firmar y
// comprueba que la propuesta siga activa; la wallet solo firma y envía.
import { useState } from "react";
import { getWallets } from "@wallet-standard/app";
import type { Locale } from "@/lib/locale";

type Props = {
  multisig: string;
  transactionIndex: string;
  reportId: string;
  /** Motivo por el que no se puede firmar aquí (demo, otra red, propuesta no activa). */
  disabledReason?: string;
  locale: Locale;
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

export function RejectButton({ multisig, transactionIndex, reportId, disabledReason, locale }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const t = (es: string, en: string) => (locale === "en" ? en : es);

  if (disabledReason) {
    return (
      <>
        <button type="button" className="boton boton-claro" aria-disabled="true" aria-describedby="firmar-nota">
          {t("Firmar un rechazo en Squads", "Sign a rejection in Squads")}
        </button>
        <p className="nota" id="firmar-nota">{disabledReason}</p>
      </>
    );
  }

  async function reject(wallet: WalletLike) {
    try {
      setPhase({ kind: "working", step: t(`Conectando ${wallet.name}…`, `Connecting ${wallet.name}…`) });
      const { accounts } = await (wallet.features["standard:connect"] as ConnectFeature).connect();
      const account = accounts.find((a) => a.chains.includes(CHAIN)) ?? accounts[0];
      if (!account) throw new Error(t("La wallet no compartió ninguna cuenta.", "The wallet did not share any account."));

      setPhase({ kind: "working", step: t("Comprobando que la propuesta siga activa…", "Checking that the proposal is still active…") });
      const res = await fetch("/api/v1/rejections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cluster: "devnet", multisigAddress: multisig, transactionIndex, member: account.address, reportId }),
      });
      const body = (await res.json()) as { transaction?: string; detail?: string };
      if (!res.ok || !body.transaction) throw new Error(body.detail ?? t("No se pudo preparar el rechazo.", "Could not prepare the rejection."));

      setPhase({ kind: "working", step: t("Firma el rechazo en tu wallet…", "Sign the rejection in your wallet…") });
      const transaction = Uint8Array.from(atob(body.transaction), (c) => c.charCodeAt(0));
      const [out] = await (wallet.features["solana:signAndSendTransaction"] as SignAndSendFeature).signAndSendTransaction({
        account,
        chain: CHAIN,
        transaction,
      });
      if (!out) throw new Error(t("La wallet no devolvió la firma.", "The wallet did not return a signature."));
      setPhase({ kind: "sent", signature: base58(out.signature) });
    } catch (e) {
      const message = e instanceof Error ? e.message : t("No se pudo firmar.", "Could not sign.");
      setPhase({ kind: "error", message: /reject|denied|cancel/i.test(message) ? t("Cancelaste la firma en la wallet.", "You cancelled the signature in the wallet.") : message });
    }
  }

  function start() {
    const wallets = eligibleWallets();
    if (wallets.length === 0) {
      setPhase({ kind: "error", message: t("No encontramos una wallet de Solana compatible en este navegador (Phantom, Solflare o Backpack).", "We found no compatible Solana wallet in this browser (Phantom, Solflare or Backpack).") });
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
          {phase.kind === "working" ? phase.step : t("Firmar un rechazo en Squads", "Sign a rejection in Squads")}
        </button>
      )}
      {phase.kind === "choosing" && (
        <div className="elegir-wallet" role="group" aria-label={t("Elige una wallet", "Choose a wallet")}>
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
            {t("Rechazo enviado a devnet.", "Rejection sent to devnet.")}{" "}
            <a href={`https://explorer.solana.com/tx/${phase.signature}?cluster=devnet`} target="_blank" rel="noreferrer">
              {t("Ver la transacción", "View the transaction")}
            </a>
          </>
        ) : phase.kind === "error" ? (
          phase.message
        ) : (
          t("Acción de gobernanza en devnet: tu wallet de miembro vota en contra de la propuesta.", "Governance action on devnet: your member wallet votes against the proposal.")
        )}
      </p>
    </>
  );
}
