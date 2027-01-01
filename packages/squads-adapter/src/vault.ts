// Decodifica las instrucciones de una transacción de bóveda de Squads v4.
// Solo interpreta lo que conoce; todo lo demás sale como "Unsupported".
import { PublicKey } from "@solana/web3.js";
import type { Address, VaultInstruction, Locale } from "@authdiff/domain";

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
const HARMLESS_PROGRAMS = new Set([
  "ComputeBudget111111111111111111111111111111",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLfmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
]);

export interface CompiledInstruction {
  programIdIndex: number;
  accountIndexes: Uint8Array | number[];
  data: Uint8Array | number[];
}

export interface VaultMessageLike {
  accountKeys: PublicKey[];
  instructions: CompiledInstruction[];
  addressTableLookups: { accountKey: PublicKey; writableIndexes: Uint8Array | number[]; readonlyIndexes: Uint8Array | number[] }[];
}

export interface TokenAccountInfo {
  mint: Address;
  owner: Address;
}

/**
 * Cuentas en el orden en que las indexan las instrucciones: las estáticas, las
 * escribibles de cada tabla y después las de solo lectura. null = no se pudo leer.
 */
export function resolveAccountKeys(message: VaultMessageLike, tables: Record<Address, PublicKey[]>): (Address | null)[] {
  const from = (pick: "writableIndexes" | "readonlyIndexes") =>
    message.addressTableLookups.flatMap((l) =>
      Array.from(l[pick], (i) => tables[l.accountKey.toBase58()]?.[i]?.toBase58() ?? null),
    );
  return [...message.accountKeys.map((k) => k.toBase58()), ...from("writableIndexes"), ...from("readonlyIndexes")];
}

/** Datos de una cuenta de token; null si no lo es (mint, multisig u otro programa). */
export function parseTokenAccount(owner: Address, data: Uint8Array): TokenAccountInfo | null {
  if (owner !== TOKEN_PROGRAM && owner !== TOKEN_2022_PROGRAM) return null;
  // 165 bytes; Token-2022 con extensiones marca el tipo en el byte 165 (2 = cuenta).
  if (data.length !== 165 && !(data.length > 165 && data[165] === 2)) return null;
  return {
    mint: new PublicKey(data.slice(0, 32)).toBase58(),
    owner: new PublicKey(data.slice(32, 64)).toBase58(),
  };
}

interface Parsed {
  program: Address;
  accounts: Address[];
  data: Buffer;
}

type Translate = (es: string, en: string) => string;
const translate = (locale: Locale): Translate => (es, en) => (locale === "en" ? en : es);

function parse(keys: (Address | null)[], ix: CompiledInstruction): Parsed | null {
  const program = keys[ix.programIdIndex];
  const accounts = Array.from(ix.accountIndexes, (i) => keys[i] ?? null);
  if (!program || accounts.some((a) => a === null)) return null;
  return { program, accounts: accounts as Address[], data: Buffer.from(Uint8Array.from(ix.data)) };
}

function createdAta(p: Parsed): [Address, TokenAccountInfo] | null {
  if (p.program !== ATA_PROGRAM || (p.data.length > 0 && p.data[0]! > 1)) return null;
  const [, ata, wallet, mint, , tokenProgram] = p.accounts;
  if (!ata || !wallet || !mint || !tokenProgram) return null;
  const [expected] = PublicKey.findProgramAddressSync(
    [wallet, tokenProgram, mint].map((a) => new PublicKey(a).toBuffer()),
    new PublicKey(ATA_PROGRAM),
  );
  return expected.toBase58() === ata ? [ata, { owner: wallet, mint }] : null;
}

/** Cuentas cuyo dueño y mint hay que leer de la red para entender a quién se paga. */
export function accountsToRead(keys: (Address | null)[], instructions: CompiledInstruction[]): Address[] {
  const out = new Set<Address>();
  for (const ix of instructions) {
    const p = parse(keys, ix);
    if (!p) continue;
    const add = (...indexes: number[]) => indexes.forEach((i) => p.accounts[i] && out.add(p.accounts[i]!));
    if (p.program === TOKEN_PROGRAM || p.program === TOKEN_2022_PROGRAM) {
      if (p.data[0] === 3) add(0, 1);
      if (p.data[0] === 12) add(0, 2);
      if (p.data[0] === 4 || p.data[0] === 13) add(0);
    } else if (p.program === SYSTEM_PROGRAM && p.data.length >= 4 && [2, 5, 11].includes(p.data.readUInt32LE(0))) {
      add(p.data.readUInt32LE(0) === 11 ? 2 : 1);
    }
  }
  return [...out];
}

export function decodeVaultInstructions(
  vault: Address,
  keys: (Address | null)[],
  instructions: CompiledInstruction[],
  tokenAccounts: Record<Address, TokenAccountInfo>,
  locale: Locale = "es",
): VaultInstruction[] {
  const t = translate(locale);
  const known = { ...tokenAccounts };
  // Una cuenta de destino puede crearse dentro de la misma transacción.
  for (const ix of instructions) {
    const p = parse(keys, ix);
    const ata = p && createdAta(p);
    if (ata) known[ata[0]] ??= ata[1];
  }
  return instructions.flatMap((ix, n) => {
    const p = parse(keys, ix);
    if (!p) return [unsupported(t(`instrucción ${n + 1}: usa una cuenta de una tabla de direcciones que no pudimos leer`, `instruction ${n + 1}: uses an account from an address lookup table we could not read`))];
    return decodeOne(vault, p, known, t) ?? [unsupported(t(`instrucción ${n + 1} del programa ${p.program}`, `instruction ${n + 1} of program ${p.program}`))];
  });
}

const unsupported = (description: string): VaultInstruction => ({ kind: "Unsupported", description });
const sensitive = (description: string): VaultInstruction => ({ kind: "Sensitive", description });
const benign = (description: string): VaultInstruction => ({ kind: "Benign", description });

/** null = no sabemos leerla. */
function decodeOne(vault: Address, p: Parsed, known: Record<Address, TokenAccountInfo>, t: Translate): VaultInstruction[] | null {
  if (HARMLESS_PROGRAMS.has(p.program)) return [benign(t("Memo o presupuesto de cómputo", "Memo or compute budget"))];
  if (p.program === ATA_PROGRAM) return createdAta(p) ? [benign(t("Crea una cuenta de token", "Creates a token account"))] : null;
  if (p.program === SYSTEM_PROGRAM) return decodeSystem(vault, p, known, t);
  if (p.program === TOKEN_PROGRAM || p.program === TOKEN_2022_PROGRAM) return decodeToken(p, known, t);
  if (p.program === UPGRADEABLE_LOADER) return decodeLoader(p, t);
  return null;
}

function decodeSystem(vault: Address, { accounts: a, data }: Parsed, known: Record<Address, TokenAccountInfo>, t: Translate): VaultInstruction[] | null {
  if (data.length < 4) return null;
  const tag = data.readUInt32LE(0);
  const transfer = (from: Address | undefined, to: Address | undefined): VaultInstruction[] | null => {
    if (!from || !to || data.length < 12) return null;
    // SOL enviado a una cuenta de token de la propia bóveda (SOL envuelto) no sale de ella.
    return [{ kind: "SolTransfer", from, to: known[to]?.owner === vault ? vault : to, lamports: data.readBigUInt64LE(4).toString() }];
  };
  const assign = (target: Address | undefined, offset: number): VaultInstruction[] | null =>
    target && data.length >= offset + 32
      ? [{ kind: "AuthorityChange", target, role: t("el programa dueño de la cuenta", "the account's owner program"), newAuthority: new PublicKey(data.subarray(offset, offset + 32)).toBase58() }]
      : null;
  switch (tag) {
    case 0:
      return a[1] && data.length >= 52
        ? [sensitive(t(
            `Crea la cuenta ${a[1]} con ${data.readBigUInt64LE(4)} lamports, controlada por el programa ${new PublicKey(data.subarray(20, 52)).toBase58()}`,
            `Creates account ${a[1]} with ${data.readBigUInt64LE(4)} lamports, controlled by program ${new PublicKey(data.subarray(20, 52)).toBase58()}`,
          ))]
        : null;
    case 1:
      return assign(a[0], 4);
    case 2:
      return transfer(a[0], a[1]);
    case 3:
      return [sensitive(t("Crea una cuenta derivada y le envía SOL", "Creates a derived account and sends it SOL"))];
    case 4:
    case 6:
    case 7:
    case 12:
      return [sensitive(t("Opera una cuenta de durable nonce, que permite firmar transacciones sin fecha de caducidad", "Operates a durable nonce account, which allows signing transactions with no expiry"))];
    case 5:
      return transfer(a[0], a[1]);
    case 8:
    case 9:
      return [sensitive(t("Reserva espacio en una cuenta", "Allocates space in an account"))];
    case 10:
      return assign(a[0], data.length - 32);
    case 11:
      return transfer(a[0], a[2]);
    default:
      return null;
  }
}

const AUTHORITY_ROLES: [string, string][] = [
  ["la autoridad de emisión", "the mint authority"],
  ["la autoridad de congelamiento", "the freeze authority"],
  ["el dueño", "the owner"],
  ["la autoridad de cierre", "the close authority"],
];

function decodeToken({ accounts: a, data }: Parsed, known: Record<Address, TokenAccountInfo>, t: Translate): VaultInstruction[] | null {
  const tag = data[0];
  const amount = () => data.readBigUInt64LE(1).toString();
  const transfer = (source: Address, destination: Address, mint: Address | null): VaultInstruction[] => [{
    kind: "TokenTransfer",
    source,
    destination,
    destinationOwner: known[destination]?.owner ?? null,
    mint: mint ?? known[source]?.mint ?? known[destination]?.mint ?? null,
    amount: amount(),
  }];
  switch (tag) {
    case 3:
      return data.length >= 9 && a[1] ? transfer(a[0]!, a[1], null) : null;
    case 12:
      return data.length >= 10 && a[2] ? transfer(a[0]!, a[2], a[1]!) : null;
    case 4:
      return data.length >= 9 && a[1] ? [{ kind: "TokenApprove", source: a[0]!, delegate: a[1], mint: known[a[0]!]?.mint ?? null, amount: amount() }] : null;
    case 13:
      return data.length >= 10 && a[2] ? [{ kind: "TokenApprove", source: a[0]!, delegate: a[2], mint: a[1]!, amount: amount() }] : null;
    case 5:
      return [benign(t("Revoca un delegado", "Revokes a delegate"))];
    case 6: {
      if (!a[0] || data.length < 3 || (data[2] === 1 && data.length < 35)) return null;
      return [{
        kind: "AuthorityChange",
        target: a[0],
        role: AUTHORITY_ROLES[data[1]!] ? t(...AUTHORITY_ROLES[data[1]!]!) : t(`la autoridad de extensión ${data[1]}`, `extension authority ${data[1]}`),
        newAuthority: data[2] === 1 ? new PublicKey(data.subarray(3, 35)).toBase58() : null,
      }];
    }
    case 7:
    case 14:
      return data.length >= 9 && a[1] ? [sensitive(t(`Emite ${amount()} unidades nuevas de ${a[0]} en la cuenta ${a[1]}`, `Mints ${amount()} new units of ${a[0]} into account ${a[1]}`))] : null;
    case 8:
    case 15:
      return data.length >= 9 && a[1] ? [sensitive(t(`Quema ${amount()} unidades de ${a[1]}`, `Burns ${amount()} units of ${a[1]}`))] : null;
    case 9:
      return a[1] ? [{ kind: "CloseAccount", account: a[0]!, destination: a[1] }] : null;
    case 10:
    case 11:
      return [sensitive(t(`${tag === 10 ? "Congela" : "Descongela"} la cuenta de token ${a[0]}`, `${tag === 10 ? "Freezes" : "Thaws"} token account ${a[0]}`))];
    case 17:
      return [benign(t("Sincroniza el saldo de SOL envuelto", "Syncs the wrapped SOL balance"))];
    default:
      return null;
  }
}

function decodeLoader({ accounts: a, data }: Parsed, t: Translate): VaultInstruction[] | null {
  const upgradeAuthority = t("la autoridad de actualización", "the upgrade authority");
  if (data.length < 4) return null;
  switch (data.readUInt32LE(0)) {
    case 3:
      return a[1] && a[2] ? [{ kind: "ProgramUpgrade", program: a[1], buffer: a[2] }] : null;
    case 4:
      return a[0] ? [{ kind: "AuthorityChange", target: a[0], role: upgradeAuthority, newAuthority: a[2] ?? null }] : null;
    case 7:
      return a[0] && a[2] ? [{ kind: "AuthorityChange", target: a[0], role: upgradeAuthority, newAuthority: a[2] }] : null;
    case 5: {
      if (!a[0] || !a[1]) return null;
      const close: VaultInstruction = { kind: "CloseAccount", account: a[0], destination: a[1] };
      return a[3] ? [close, sensitive(t(`Cierra el programa ${a[3]}. No se puede deshacer`, `Closes program ${a[3]}. This cannot be undone`))] : [close];
    }
    case 6:
      return [sensitive(t("Amplía el espacio de un programa", "Extends a program's space"))];
    default:
      return null;
  }
}
