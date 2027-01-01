// Reglas para transacciones de bóveda: qué fondos salen, a quién, y qué
// autoridades cambian de manos. Trabaja sobre instrucciones ya decodificadas.
import type { Address, Evidence, Finding, Locale, VaultInstruction, VaultPayload, VaultRules } from "@authdiff/domain";
import { formatAmount, shortAddress, translator } from "./format.ts";

const SOL_MINT = "11111111111111111111111111111111";
type Tokens = Record<Address, { symbol: string; decimals: number }>;

interface Outflow {
  /** Wallet que recibe; null si no se pudo leer. */
  to: Address | null;
  mint: Address | null;
  amount: bigint;
}

function amountText(tokens: Tokens, mint: Address | null, amount: bigint, locale?: Locale): string {
  if (mint === SOL_MINT) return formatAmount(String(amount), 9, "SOL", locale);
  const token = mint === null ? undefined : tokens[mint];
  if (token) return formatAmount(String(amount), token.decimals, token.symbol, locale);
  const t = translator(locale);
  const name = mint === null ? t("un token sin identificar", "an unidentified token") : shortAddress(mint);
  return t(`${amount} unidades de ${name}`, `${amount} units of ${name}`);
}

function outflowOf(ix: VaultInstruction): Outflow | null {
  if (ix.kind === "SolTransfer") return { to: ix.to, mint: SOL_MINT, amount: BigInt(ix.lamports) };
  if (ix.kind === "TokenTransfer") return { to: ix.destinationOwner, mint: ix.mint, amount: BigInt(ix.amount) };
  return null;
}

const decoded = (description: string): Evidence => ({ kind: "decoded_instruction", description, simulated: false });

function finding(
  ruleId: string,
  status: Finding["status"],
  capability: string,
  after: string,
  message: string,
  before = "—",
): Finding {
  return { ruleId, status, capability, before, after, message, evidence: [decoded(after)] };
}

export function vaultFindings(payload: VaultPayload, rules: VaultRules | undefined, tokens: Tokens, locale: Locale = "es"): Finding[] {
  const t = translator(locale);
  const money = (mint: Address | null, amount: bigint) => amountText(tokens, mint, amount, locale);
  const fromVault = t("En la bóveda", "In the vault");
  const takeOut = t("Sacar fondos de la bóveda", "Take funds out of the vault");
  const findings: Finding[] = [];
  const own = (a: Address | null) => a === payload.vault;

  // Pagos: se agrupan por destinatario y token, y se suman por token, para que
  // repartir un monto en varias instrucciones no esquive el máximo.
  const byDestination = new Map<string, Outflow>();
  const byMint = new Map<string, bigint>();
  for (const ix of payload.instructions) {
    const out = outflowOf(ix);
    if (!out || own(out.to)) continue;
    const key = `${out.to}|${out.mint}`;
    byDestination.set(key, { ...out, amount: (byDestination.get(key)?.amount ?? 0n) + out.amount });
    if (out.mint !== null) byMint.set(out.mint, (byMint.get(out.mint) ?? 0n) + out.amount);
  }

  for (const { to, mint, amount } of byDestination.values()) {
    const who = to === null ? t("un dueño desconocido", "an unknown owner") : shortAddress(to);
    const what = t(`${money(mint, amount)} a ${who}`, `${money(mint, amount)} to ${who}`);
    const f = (status: Finding["status"], message: string) =>
      finding("vault_transfer", status, takeOut, what, message, fromVault);
    if (to === null || mint === null) {
      findings.push(f("inconclusive", t("No pudimos leer el dueño o el token de la cuenta de destino. Sin eso no podemos concluir.", "We could not read the owner or the token of the destination account. Without that we cannot conclude.")));
    } else if (!rules) {
      findings.push(f("review", t("Tu política no tiene reglas para pagos desde la bóveda: una persona debe revisar el destino.", "Your policy has no rules for payments from the vault: a person must review the destination.")));
    } else if (!rules.allowedDestinations.includes(to)) {
      findings.push(f("violation", t(`Envía fondos a ${shortAddress(to)}, que no está entre los destinos aprobados.`, `Sends funds to ${shortAddress(to)}, which is not an approved destination.`)));
    } else {
      findings.push(f("pass", t("El destinatario está entre los destinos aprobados.", "The recipient is an approved destination.")));
    }
  }

  if (rules) {
    for (const [mint, total] of byMint) {
      const max = rules.maxAmountByMint[mint];
      const text = money(mint, total);
      const f = (status: Finding["status"], message: string) =>
        finding("vault_amount", status, t("Total que sale en esta propuesta, por token", "Total leaving in this proposal, per token"), text, message);
      if (max === undefined) {
        findings.push(f("review", t("Tu política no fija un máximo por propuesta para este token.", "Your policy sets no per-proposal maximum for this token.")));
      } else if (total > BigInt(max)) {
        findings.push(f("violation", t(`Salen ${text}; tu política fija un máximo de ${money(mint, BigInt(max))} por propuesta.`, `${text} leaves; your policy sets a maximum of ${money(mint, BigInt(max))} per proposal.`)));
      } else {
        findings.push(f("pass", t(`El total queda dentro del máximo de ${money(mint, BigInt(max))}.`, `The total is within the ${money(mint, BigInt(max))} maximum.`)));
      }
    }
  }

  for (const ix of payload.instructions) {
    switch (ix.kind) {
      case "TokenApprove":
        findings.push(finding(
          "vault_delegate",
          "violation",
          t("Mover tokens sin propuesta (delegados)", "Move tokens without a proposal (delegates)"),
          t(`${shortAddress(ix.delegate)} podrá gastar ${money(ix.mint, BigInt(ix.amount))}`, `${shortAddress(ix.delegate)} will be able to spend ${money(ix.mint, BigInt(ix.amount))}`),
          t(`Autoriza a ${shortAddress(ix.delegate)} a mover tokens de la bóveda sin volver a pedir firmas.`, `Allows ${shortAddress(ix.delegate)} to move vault tokens without asking for signatures again.`),
          t("Nadie", "Nobody"),
        ));
        break;
      case "AuthorityChange": {
        const next = ix.newAuthority === null ? t("nadie", "nobody") : shortAddress(ix.newAuthority);
        const stays = own(ix.newAuthority);
        const gives = ix.newAuthority !== null && !stays;
        findings.push(finding(
          "vault_authority",
          gives ? "violation" : "review",
          t(`Controlar ${shortAddress(ix.target)} (${ix.role})`, `Control ${shortAddress(ix.target)} (${ix.role})`),
          t(`Pasa a ${stays ? "la bóveda" : next}`, `Moves to ${stays ? "the vault" : next}`),
          gives
            ? t(`Entrega ${ix.role} de ${shortAddress(ix.target)} a ${next}. La bóveda deja de controlarlo.`, `Hands ${ix.role} of ${shortAddress(ix.target)} to ${next}. The vault no longer controls it.`)
            : ix.newAuthority === null
              ? t(`Elimina ${ix.role} de ${shortAddress(ix.target)}. No se puede deshacer.`, `Removes ${ix.role} of ${shortAddress(ix.target)}. This cannot be undone.`)
              : t(`Cambia ${ix.role} de ${shortAddress(ix.target)}, que sigue en la bóveda.`, `Changes ${ix.role} of ${shortAddress(ix.target)}, which stays in the vault.`),
          t("La bóveda", "The vault"),
        ));
        break;
      }
      case "ProgramUpgrade":
        findings.push(finding(
          "vault_upgrade",
          "review",
          t("Cambiar el código de un programa", "Change a program's code"),
          t(`${shortAddress(ix.program)} se reemplaza con el buffer ${shortAddress(ix.buffer)}`, `${shortAddress(ix.program)} is replaced with buffer ${shortAddress(ix.buffer)}`),
          t("Reemplaza el código de un programa. AuthDiff no revisa el código nuevo: comparen el hash del buffer con el de la compilación que auditaron.", "Replaces a program's code. AuthDiff does not review the new code: compare the buffer hash with the build you audited."),
        ));
        break;
      case "CloseAccount": {
        const toVault = own(ix.destination);
        const allowed = rules?.allowedDestinations.includes(ix.destination) ?? false;
        findings.push(finding(
          "vault_close",
          toVault ? "pass" : allowed || !rules ? "review" : "violation",
          t("Cerrar cuentas y retirar su saldo", "Close accounts and withdraw their balance"),
          t(`Cierra ${shortAddress(ix.account)}; su SOL va a ${toVault ? "la bóveda" : shortAddress(ix.destination)}`, `Closes ${shortAddress(ix.account)}; its SOL goes to ${toVault ? "the vault" : shortAddress(ix.destination)}`),
          toVault
            ? t("El saldo vuelve a la bóveda.", "The balance returns to the vault.")
            : allowed || !rules
              ? t("Al cerrar la cuenta sale todo su SOL, incluido el SOL envuelto, por un monto que no está en la instrucción.", "Closing the account releases all its SOL, including wrapped SOL, an amount that is not in the instruction.")
              : t(`Al cerrar la cuenta, todo su SOL va a ${shortAddress(ix.destination)}, que no está entre los destinos aprobados.`, `Closing the account sends all its SOL to ${shortAddress(ix.destination)}, which is not an approved destination.`),
        ));
        break;
      }
      case "Sensitive":
        findings.push(finding("vault_sensitive", "review", t("Acción que necesita una persona", "Action that needs a person"), ix.description, t(`${ix.description}. Ninguna regla automática puede aprobarlo.`, `${ix.description}. No automatic rule can approve it.`)));
        break;
    }
  }

  const unread = payload.instructions.some((ix) => ix.kind === "Unsupported");
  if (findings.length === 0 && !unread) {
    findings.push(finding(
      "vault_transfer",
      "pass",
      takeOut,
      t("Nada", "Nothing"),
      t("La transacción no saca fondos de la bóveda ni cambia autoridades.", "The transaction takes no funds out of the vault and changes no authorities."),
      fromVault,
    ));
  }
  return findings;
}
