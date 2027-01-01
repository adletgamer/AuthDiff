// Frontera con Squads v4. Aquí, y solo aquí, se usa @sqds/multisig
// (que depende de @solana/web3.js 1.x). Hacia fuera solo salen tipos de
// @authdiff/domain: strings base58 y enteros serializados.
import * as sq from "@sqds/multisig";
import { PublicKey, TransactionMessage, VersionedTransaction, type AccountInfo, type Connection } from "@solana/web3.js";
import { createHash } from "node:crypto";
import bs58 from "bs58";
import type {
  Address,
  Cluster,
  ConfigAction,
  MemberPermissions,
  MultisigSnapshot,
  SpendingLimitSnapshot,
  SpendingPeriod,
  StateCapture,
  VaultPayload,
  Locale,
} from "@authdiff/domain";
import { accountsToRead, decodeVaultInstructions, parseTokenAccount, resolveAccountKeys, type TokenAccountInfo } from "./vault.ts";

export * from "./vault.ts";

export const SQUADS_V4_PROGRAM_ID = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
const DEFAULT_PUBKEY = PublicKey.default.toBase58();

/** Bits de Permissions en Squads v4. */
const MASK = { initiate: 1, vote: 2, execute: 4 } as const;

export function permissionsFromMask(mask: number): MemberPermissions {
  return {
    initiate: (mask & MASK.initiate) !== 0,
    vote: (mask & MASK.vote) !== 0,
    execute: (mask & MASK.execute) !== 0,
  };
}

const PERIOD: Record<number, SpendingPeriod> = {
  [sq.types.Period.OneTime]: "one_time",
  [sq.types.Period.Day]: "day",
  [sq.types.Period.Week]: "week",
  [sq.types.Period.Month]: "month",
};

function bignumToString(value: { toString(): string } | number | bigint): string {
  return BigInt(value.toString()).toString();
}

export function mapSpendingLimit(address: Address, acc: sq.accounts.SpendingLimit): SpendingLimitSnapshot {
  return {
    address,
    vaultIndex: acc.vaultIndex,
    mint: acc.mint.toBase58(),
    amount: bignumToString(acc.amount),
    remainingAmount: bignumToString(acc.remainingAmount),
    period: PERIOD[acc.period] ?? "one_time",
    members: acc.members.map((m) => m.toBase58()),
    destinations: acc.destinations.map((d) => d.toBase58()),
  };
}

export function mapMultisig(
  address: Address,
  acc: sq.accounts.Multisig,
  spendingLimits: SpendingLimitSnapshot[] = [],
): MultisigSnapshot {
  const authority = acc.configAuthority.toBase58();
  return {
    address,
    threshold: acc.threshold,
    timeLockSeconds: acc.timeLock,
    configAuthority: authority === DEFAULT_PUBKEY ? null : authority,
    members: acc.members.map((m) => ({
      address: m.key.toBase58(),
      permissions: permissionsFromMask(m.permissions.mask),
    })),
    spendingLimits,
  };
}

/** Traduce las acciones del SDK a ConfigAction. Lo que no sabemos interpretar queda como Unsupported. */
export function mapConfigActions(multisigPda: Address, actions: sq.types.ConfigAction[]): ConfigAction[] {
  const msPk = new PublicKey(multisigPda);
  return actions.map((a): ConfigAction => {
    switch (a.__kind) {
      case "AddMember":
        return {
          kind: "AddMember",
          member: { address: a.newMember.key.toBase58(), permissions: permissionsFromMask(a.newMember.permissions.mask) },
        };
      case "RemoveMember":
        return { kind: "RemoveMember", address: a.oldMember.toBase58() };
      case "ChangeThreshold":
        return { kind: "ChangeThreshold", newThreshold: a.newThreshold };
      case "SetTimeLock":
        return { kind: "SetTimeLock", newTimeLockSeconds: a.newTimeLock };
      case "AddSpendingLimit": {
        const [pda] = sq.getSpendingLimitPda({ multisigPda: msPk, createKey: a.createKey });
        return {
          kind: "AddSpendingLimit",
          spendingLimit: {
            address: pda.toBase58(),
            vaultIndex: a.vaultIndex,
            mint: a.mint.toBase58(),
            amount: bignumToString(a.amount),
            period: PERIOD[a.period] ?? "one_time",
            members: a.members.map((m) => m.toBase58()),
            destinations: a.destinations.map((d) => d.toBase58()),
          },
        };
      }
      case "RemoveSpendingLimit":
        return { kind: "RemoveSpendingLimit", address: a.spendingLimit.toBase58() };
      default:
        return { kind: "Unsupported", description: (a as { __kind: string }).__kind };
    }
  });
}

export function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export interface ProposalRef {
  cluster: Cluster;
  multisig: Address;
  transactionIndex: string;
}

export interface CapturedProposal {
  ref: ProposalRef;
  proposalAddress: Address;
  transactionAddress: Address;
  proposalStatus: string;
  /** false si el RPC no permitió leer los límites de gasto existentes. */
  spendingLimitsRead: boolean;
  before: MultisigSnapshot;
  actions: ConfigAction[];
  /** Solo en transacciones de bóveda. */
  vault?: VaultPayload;
  capture: StateCapture;
  /** Bytes crudos en base64 por dirección, para guardar como evidencia. */
  raw: Record<Address, string>;
}

export class ProposalNotFoundError extends Error {}
export class UnsupportedTransactionError extends Error {}

type TransactionKind = "config" | "vault";

/** Tipo de transacción según su discriminador. Los lotes (batch) aún no se cubren. */
export function transactionKind(owner: Address, data: Uint8Array, locale: Locale = "es"): TransactionKind {
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  const is = (d: number[]) => Buffer.from(d).equals(Buffer.from(data.subarray(0, 8)));
  if (owner === SQUADS_V4_PROGRAM_ID) {
    if (is(sq.accounts.configTransactionDiscriminator)) return "config";
    if (is(sq.accounts.vaultTransactionDiscriminator)) return "vault";
    if (is(sq.accounts.batchDiscriminator)) {
      throw new UnsupportedTransactionError(t("Es un lote (batch) de transacciones: AuthDiff todavía no lo cubre", "This is a batch of transactions: AuthDiff does not cover it yet"));
    }
  }
  throw new UnsupportedTransactionError(t("La cuenta no es una transacción de configuración ni de bóveda de Squads v4", "The account is not a Squads v4 config or vault transaction"));
}

/**
 * Lee lo que hace una transacción de bóveda. Además de la propia transacción,
 * necesita las tablas de direcciones y las cuentas de token que toca, para
 * saber quién es el dueño de cada destino.
 */
export async function readVaultPayload(
  conn: Connection,
  multisigPda: PublicKey,
  txInfo: AccountInfo<Buffer>,
  locale: Locale = "es",
): Promise<{ vault: VaultPayload; read: [PublicKey, AccountInfo<Buffer> | null][] }> {
  const tx = sq.accounts.VaultTransaction.fromAccountInfo(txInfo)[0];
  const vaultPda = sq.getVaultPda({ multisigPda, index: tx.vaultIndex })[0].toBase58();
  const tables: Record<Address, PublicKey[]> = {};
  for (const lookup of tx.message.addressTableLookups) {
    const table = await conn.getAddressLookupTable(lookup.accountKey);
    // Si no se puede leer, sus cuentas quedan sin resolver y el informe no concluye.
    if (table.value) tables[lookup.accountKey.toBase58()] = table.value.state.addresses;
  }
  const keys = resolveAccountKeys(tx.message, tables);
  const wanted = accountsToRead(keys, tx.message.instructions).map((a) => new PublicKey(a));
  const read: [PublicKey, AccountInfo<Buffer> | null][] = [];
  for (let i = 0; i < wanted.length; i += 100) {
    const chunk = wanted.slice(i, i + 100);
    const infos = await conn.getMultipleAccountsInfo(chunk, "confirmed");
    chunk.forEach((pk, n) => read.push([pk, infos[n] ?? null]));
  }
  const tokenAccounts: Record<Address, TokenAccountInfo> = {};
  for (const [pk, info] of read) {
    const parsed = info && parseTokenAccount(info.owner.toBase58(), info.data);
    if (parsed) tokenAccounts[pk.toBase58()] = parsed;
  }
  return {
    vault: {
      vaultIndex: tx.vaultIndex,
      vault: vaultPda,
      instructions: decodeVaultInstructions(vaultPda, keys, tx.message.instructions, tokenAccounts, locale),
    },
    read,
  };
}

/**
 * Lee en una sola llamada getMultipleAccounts el multisig, la transacción y la
 * propuesta, así comparten el mismo contexto de lectura.
 */
export async function captureProposal(conn: Connection, ref: ProposalRef, locale: Locale = "es"): Promise<CapturedProposal> {
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  const multisigPda = new PublicKey(ref.multisig);
  const index = BigInt(ref.transactionIndex);
  const [txPda] = sq.getTransactionPda({ multisigPda, index });
  const [proposalPda] = sq.getProposalPda({ multisigPda, transactionIndex: index });

  const res = await conn.getMultipleAccountsInfoAndContext([multisigPda, txPda, proposalPda], "confirmed");
  const [msInfo, txInfo, propInfo] = res.value;
  if (!msInfo) throw new ProposalNotFoundError(t(`No existe el multisig ${ref.multisig}`, `Multisig ${ref.multisig} does not exist`));
  if (!txInfo) throw new ProposalNotFoundError(t(`No existe la transacción ${ref.transactionIndex}`, `Transaction ${ref.transactionIndex} does not exist`));

  const ms = sq.accounts.Multisig.fromAccountInfo(msInfo)[0];
  let actions: ConfigAction[] = [];
  let vault: VaultPayload | undefined;
  let vaultRead: [PublicKey, AccountInfo<Buffer> | null][] = [];
  if (transactionKind(txInfo.owner.toBase58(), txInfo.data, locale) === "config") {
    actions = mapConfigActions(ref.multisig, sq.accounts.ConfigTransaction.fromAccountInfo(txInfo)[0].actions);
  } else {
    ({ vault, read: vaultRead } = await readVaultPayload(conn, multisigPda, txInfo, locale));
  }
  const proposalStatus = propInfo ? sq.accounts.Proposal.fromAccountInfo(propInfo)[0].status.__kind : "None";

  // getProgramAccounts no está disponible en todos los RPC públicos; si falla,
  // se declara como límite de cobertura en lugar de inventar "sin límites".
  let limits: SpendingLimitSnapshot[] = [];
  let spendingLimitsRead = true;
  try {
    limits = await readSpendingLimits(conn, multisigPda);
  } catch {
    spendingLimitsRead = false;
  }

  const infos: [PublicKey, AccountInfo<Buffer> | null][] = [
    [multisigPda, msInfo],
    [txPda, txInfo],
    [proposalPda, propInfo ?? null],
    ...vaultRead,
  ];
  return {
    ref,
    proposalAddress: proposalPda.toBase58(),
    transactionAddress: txPda.toBase58(),
    proposalStatus,
    spendingLimitsRead,
    before: mapMultisig(ref.multisig, ms, limits),
    actions,
    ...(vault ? { vault } : {}),
    capture: {
      slot: res.context.slot,
      accounts: infos.map(([pk, info]) => ({ address: pk.toBase58(), sha256: info ? sha256(info.data) : null })),
      // Una sola lectura de getMultipleAccounts: mismo contexto. Los límites
      // de gasto se leen aparte y se declaran en la cobertura si existen.
      consistent: true,
    },
    raw: Object.fromEntries(infos.filter(([, i]) => i).map(([pk, i]) => [pk.toBase58(), i!.data.toString("base64")])),
  };
}

/** Límites de gasto existentes del multisig (offset 8 = campo multisig tras el discriminador). */
export async function readSpendingLimits(conn: Connection, multisigPda: PublicKey): Promise<SpendingLimitSnapshot[]> {
  const accounts = await conn.getProgramAccounts(new PublicKey(SQUADS_V4_PROGRAM_ID), {
    commitment: "confirmed",
    filters: [
      { memcmp: { offset: 0, bytes: bs58.encode(Uint8Array.from(sq.accounts.spendingLimitDiscriminator)) } },
      { memcmp: { offset: 8, bytes: multisigPda.toBase58() } },
    ],
  });
  return accounts.map(({ pubkey, account }) =>
    mapSpendingLimit(pubkey.toBase58(), sq.accounts.SpendingLimit.fromAccountInfo(account)[0]),
  );
}

// ---------- Lectura de un multisig sin propuesta (diagnóstico cuántico) ----------

export const AUTHDIFF_GUARD_PROGRAM_ID =
  process.env.AUTHDIFF_GUARD_PROGRAM_ID ?? "CmcE8AwybY3Jxekx1Hp58YEfDnFd4RmnSTdVudx9KykG";

export class NotASquadsMultisigError extends Error {}

export async function captureMultisig(conn: Connection, address: Address, locale: Locale = "es") {
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  const pda = new PublicKey(address);
  const { context, value } = await conn.getAccountInfoAndContext(pda, "confirmed");
  if (!value) throw new ProposalNotFoundError(t(`No existe el multisig ${address}`, `Multisig ${address} does not exist`));
  const discriminator = Buffer.from(sq.accounts.multisigDiscriminator);
  if (value.owner.toBase58() !== SQUADS_V4_PROGRAM_ID || !value.data.subarray(0, 8).equals(discriminator)) {
    throw new NotASquadsMultisigError(t(`${address} no es un multisig de Squads v4`, `${address} is not a Squads v4 multisig`));
  }
  const acc = sq.accounts.Multisig.fromAccountInfo(value)[0];
  let limits: SpendingLimitSnapshot[] = [];
  let spendingLimitsRead = true;
  try {
    limits = await readSpendingLimits(conn, pda);
  } catch {
    spendingLimitsRead = false;
  }
  return { snapshot: mapMultisig(address, acc, limits), slot: context.slot, spendingLimitsRead };
}

/** Clasifica quién firma: llave Ed25519, dirección sin llave privada, o el guard de este multisig. */
export function signerKinds(multisig: Address) {
  const [guard] = PublicKey.findProgramAddressSync(
    [Buffer.from("guard"), new PublicKey(multisig).toBuffer()],
    new PublicKey(AUTHDIFF_GUARD_PROGRAM_ID),
  );
  return (address: Address): "ed25519" | "program" | "authdiff_guard" => {
    if (address === guard.toBase58()) return "authdiff_guard";
    return PublicKey.isOnCurve(new PublicKey(address).toBytes()) ? "ed25519" : "program";
  };
}

/** En Squads v4, un límite de gasto con esta mint es SOL nativo. */
export const NATIVE_SOL_MINT = "11111111111111111111111111111111";

/**
 * Lee los decimales de cada mint desde la red (SPL Token y Token-2022 guardan
 * `decimals` en el byte 44). Una mint ilegible se omite: el informe muestra
 * entonces unidades mínimas en vez de inventar decimales.
 */
export async function readMintDecimals(
  conn: Connection,
  mints: Address[],
): Promise<Record<Address, { symbol: string; decimals: number }>> {
  const out: Record<Address, { symbol: string; decimals: number }> = {};
  const spl = [...new Set(mints)].filter((m) => m !== NATIVE_SOL_MINT);
  if (mints.includes(NATIVE_SOL_MINT)) out[NATIVE_SOL_MINT] = { symbol: "SOL", decimals: 9 };
  if (spl.length === 0) return out;
  try {
    const infos = await conn.getMultipleAccountsInfo(spl.map((m) => new PublicKey(m)));
    infos.forEach((info, i) => {
      if (info && info.data.length >= 45) {
        const m = spl[i]!;
        out[m] = { symbol: `tokens ${m.slice(0, 4)}…${m.slice(-4)}`, decimals: info.data[44]! };
      }
    });
  } catch {
    // Sin decimales: el motor muestra unidades mínimas.
  }
  return out;
}

// ---------- Rechazo firmado por un miembro ----------

export class RejectNotAllowedError extends Error {}

/**
 * Mensaje sin firmar de `proposal_reject`. Puro: sin RPC, para poder probarlo.
 * El memo deja constancia on-chain de que el rechazo vino de un informe de AuthDiff.
 */
export function buildRejectMessage(params: {
  multisig: Address;
  transactionIndex: string;
  member: Address;
  recentBlockhash: string;
  memo?: string;
}): VersionedTransaction {
  const ix = sq.instructions.proposalReject({
    multisigPda: new PublicKey(params.multisig),
    transactionIndex: BigInt(params.transactionIndex),
    member: new PublicKey(params.member),
    memo: params.memo,
  });
  const message = new TransactionMessage({
    payerKey: new PublicKey(params.member),
    recentBlockhash: params.recentBlockhash,
    instructions: [ix],
  }).compileToV0Message();
  return new VersionedTransaction(message);
}

/**
 * Prepara el rechazo de una propuesta para que lo firme la wallet del miembro.
 * Comprueba en la red que la propuesta sigue activa y que la wallet puede votar;
 * así el error se explica antes de pedir una firma.
 */
export async function prepareReject(
  conn: Connection,
  params: { multisig: Address; transactionIndex: string; member: Address; memo?: string },
  locale: Locale = "es",
): Promise<{ transaction: string; lastValidBlockHeight: number }> {
  const t = (es: string, en: string) => (locale === "en" ? en : es);
  const msPk = new PublicKey(params.multisig);
  const memberPk = new PublicKey(params.member);
  const [proposalPda] = sq.getProposalPda({ multisigPda: msPk, transactionIndex: BigInt(params.transactionIndex) });
  const [msInfo, propInfo] = await conn.getMultipleAccountsInfo([msPk, proposalPda]);
  if (!msInfo) throw new RejectNotAllowedError(t("El multisig no existe en esta red.", "The multisig does not exist on this network."));
  if (!propInfo) throw new RejectNotAllowedError(t("La propuesta no existe: no hay nada que rechazar.", "The proposal does not exist: there is nothing to reject."));
  const [ms] = sq.accounts.Multisig.fromAccountInfo(msInfo);
  const [proposal] = sq.accounts.Proposal.fromAccountInfo(propInfo);
  if (proposal.status.__kind !== "Active") {
    throw new RejectNotAllowedError(t(`La propuesta está en estado ${proposal.status.__kind}; solo se puede rechazar una propuesta activa.`, `The proposal is ${proposal.status.__kind}; only an active proposal can be rejected.`));
  }
  const member = ms.members.find((m) => m.key.equals(memberPk));
  if (!member || !permissionsFromMask(member.permissions.mask).vote) {
    throw new RejectNotAllowedError(t("Esta wallet no es un miembro con permiso de voto en el multisig.", "This wallet is not a member with voting rights in the multisig."));
  }
  if (proposal.rejected.some((k) => k.equals(memberPk))) {
    throw new RejectNotAllowedError(t("Esta wallet ya rechazó la propuesta.", "This wallet has already rejected the proposal."));
  }
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = buildRejectMessage({ ...params, recentBlockhash: blockhash });
  return { transaction: Buffer.from(tx.serialize()).toString("base64"), lastValidBlockHeight };
}
