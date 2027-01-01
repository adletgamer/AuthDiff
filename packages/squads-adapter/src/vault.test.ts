// Las instrucciones las construyen @solana/web3.js y @solana/spl-token, no este
// repo: así el decodificador se compara contra las librerías oficiales.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import * as spl from "@solana/spl-token";
import { accountsToRead, decodeVaultInstructions, parseTokenAccount, resolveAccountKeys, UPGRADEABLE_LOADER, type TokenAccountInfo } from "./vault.ts";

const key = () => Keypair.generate().publicKey;
const vault = key(), other = key(), mint = key(), source = key(), destination = key(), wallet = key();
const b58 = (k: PublicKey) => k.toBase58();

function compile(list: TransactionInstruction[]) {
  const keys: PublicKey[] = [];
  const at = (k: PublicKey) => {
    const i = keys.findIndex((x) => x.equals(k));
    return i >= 0 ? i : keys.push(k) - 1;
  };
  const instructions = list.map((ix) => ({
    accountIndexes: Uint8Array.from(ix.keys.map((m) => at(m.pubkey))),
    programIdIndex: at(ix.programId),
    data: Uint8Array.from(ix.data),
  }));
  return { accountKeys: keys, instructions, addressTableLookups: [] };
}

function decode(list: TransactionInstruction[], accounts: Record<string, TokenAccountInfo> = {}) {
  const m = compile(list);
  return decodeVaultInstructions(b58(vault), resolveAccountKeys(m, {}), m.instructions, accounts);
}

test("transferencia de SOL", () => {
  assert.deepEqual(decode([SystemProgram.transfer({ fromPubkey: vault, toPubkey: other, lamports: 5_000_000_000n })]), [
    { kind: "SolTransfer", from: b58(vault), to: b58(other), lamports: "5000000000" },
  ]);
});

test("transferencias de tokens: el dueño sale de la cuenta de destino", () => {
  const known = { [b58(destination)]: { owner: b58(wallet), mint: b58(mint) } };
  const expected = { kind: "TokenTransfer", source: b58(source), destination: b58(destination), destinationOwner: b58(wallet), mint: b58(mint), amount: "25" };
  for (const ix of [
    spl.createTransferInstruction(source, destination, vault, 25n),
    spl.createTransferCheckedInstruction(source, mint, destination, vault, 25n, 6),
    spl.createTransferCheckedInstruction(source, mint, destination, vault, 25n, 6, [], spl.TOKEN_2022_PROGRAM_ID),
  ]) {
    assert.deepEqual(decode([ix], known), [expected]);
  }
});

test("destino sin leer queda con dueño null", () => {
  const [ix] = decode([spl.createTransferCheckedInstruction(source, mint, destination, vault, 1n, 6)]);
  assert.equal(ix!.kind === "TokenTransfer" && ix!.destinationOwner, null);
});

test("cuenta de token creada en la misma transacción", () => {
  const ata = spl.getAssociatedTokenAddressSync(mint, wallet);
  const out = decode([
    spl.createAssociatedTokenAccountIdempotentInstruction(vault, ata, wallet, mint),
    spl.createTransferCheckedInstruction(source, mint, ata, vault, 1n, 6),
  ]);
  assert.equal(out[0]!.kind, "Benign");
  assert.equal(out[1]!.kind === "TokenTransfer" && out[1]!.destinationOwner, b58(wallet));
});

test("una cuenta asociada falsa no sirve para hacerse pasar por un destino aprobado", () => {
  const fake = spl.createAssociatedTokenAccountIdempotentInstruction(vault, destination, wallet, mint);
  const out = decode([fake, spl.createTransferCheckedInstruction(source, mint, destination, vault, 1n, 6)]);
  assert.equal(out[0]!.kind, "Unsupported");
  assert.equal(out[1]!.kind === "TokenTransfer" && out[1]!.destinationOwner, null);
});

test("delegados, autoridades, cierre, emisión y quema", () => {
  const out = decode([
    spl.createApproveCheckedInstruction(source, mint, other, vault, 9n, 6),
    spl.createSetAuthorityInstruction(mint, vault, spl.AuthorityType.MintTokens, other),
    spl.createSetAuthorityInstruction(mint, vault, spl.AuthorityType.FreezeAccount, null),
    spl.createCloseAccountInstruction(source, other, vault),
    spl.createMintToInstruction(mint, destination, vault, 3n),
    spl.createBurnInstruction(source, mint, vault, 4n),
  ]);
  assert.deepEqual(out[0], { kind: "TokenApprove", source: b58(source), delegate: b58(other), mint: b58(mint), amount: "9" });
  assert.deepEqual(out[1], { kind: "AuthorityChange", target: b58(mint), role: "la autoridad de emisión", newAuthority: b58(other) });
  assert.equal(out[2]!.kind === "AuthorityChange" && out[2]!.newAuthority, null);
  assert.deepEqual(out[3], { kind: "CloseAccount", account: b58(source), destination: b58(other) });
  assert.deepEqual([out[4]!.kind, out[5]!.kind], ["Sensitive", "Sensitive"]);
});

test("reasignar la bóveda a otro programa y operar un nonce", () => {
  const nonce = key();
  const out = decode([
    SystemProgram.assign({ accountPubkey: vault, programId: other }),
    SystemProgram.nonceAdvance({ noncePubkey: nonce, authorizedPubkey: vault }),
    SystemProgram.nonceWithdraw({ noncePubkey: nonce, authorizedPubkey: vault, toPubkey: other, lamports: 7 }),
  ]);
  assert.deepEqual(out[0], { kind: "AuthorityChange", target: b58(vault), role: "el programa dueño de la cuenta", newAuthority: b58(other) });
  assert.equal(out[1]!.kind, "Sensitive");
  assert.deepEqual(out[2], { kind: "SolTransfer", from: b58(nonce), to: b58(other), lamports: "7" });
});

test("envolver SOL en una cuenta propia no es una salida", () => {
  const [ix] = decode([SystemProgram.transfer({ fromPubkey: vault, toPubkey: destination, lamports: 1 })], {
    [b58(destination)]: { owner: b58(vault), mint: b58(spl.NATIVE_MINT) },
  });
  assert.equal(ix!.kind === "SolTransfer" && ix!.to, b58(vault));
});

test("actualizar un programa y entregar su autoridad", () => {
  const program = key(), programData = key(), buffer = key();
  const loader = (tag: number, accounts: PublicKey[]) => {
    const data = Buffer.alloc(4);
    data.writeUInt32LE(tag);
    return new TransactionInstruction({ programId: new PublicKey(UPGRADEABLE_LOADER), data, keys: accounts.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })) });
  };
  const out = decode([loader(3, [programData, program, buffer, vault]), loader(4, [programData, vault, other]), loader(4, [programData, vault])]);
  assert.deepEqual(out[0], { kind: "ProgramUpgrade", program: b58(program), buffer: b58(buffer) });
  assert.equal(out[1]!.kind === "AuthorityChange" && out[1]!.newAuthority, b58(other));
  assert.equal(out[2]!.kind === "AuthorityChange" && out[2]!.newAuthority, null);
});

test("programas desconocidos y datos cortos no se interpretan", () => {
  const unknown = new TransactionInstruction({ programId: key(), keys: [], data: Buffer.from([3, 1]) });
  const short = new TransactionInstruction({ programId: spl.TOKEN_PROGRAM_ID, keys: [], data: Buffer.from([3]) });
  const out = decode([unknown, short, ComputeBudgetProgram.setComputeUnitLimit({ units: 1 })]);
  assert.deepEqual(out.map((i) => i.kind), ["Unsupported", "Unsupported", "Benign"]);
});

test("tablas de direcciones: primero las escribibles; sin la tabla no se concluye", () => {
  const table = key();
  const [w, r] = [key(), key()];
  const message = {
    accountKeys: [vault, SystemProgram.programId],
    instructions: [{ programIdIndex: 1, accountIndexes: [0, 2], data: SystemProgram.transfer({ fromPubkey: vault, toPubkey: w, lamports: 1 }).data }],
    addressTableLookups: [{ accountKey: table, writableIndexes: [1], readonlyIndexes: [0] }],
  };
  assert.deepEqual(resolveAccountKeys(message, { [b58(table)]: [r, w] }).slice(2), [b58(w), b58(r)]);
  const [ix] = decodeVaultInstructions(b58(vault), resolveAccountKeys(message, {}), message.instructions, {});
  assert.equal(ix!.kind, "Unsupported");
});

test("cuentas a leer y formato de una cuenta de token", () => {
  const m = compile([spl.createTransferInstruction(source, destination, vault, 1n)]);
  assert.deepEqual(accountsToRead(resolveAccountKeys(m, {}), m.instructions), [b58(source), b58(destination)]);
  const data = Buffer.alloc(165);
  mint.toBuffer().copy(data, 0);
  wallet.toBuffer().copy(data, 32);
  assert.deepEqual(parseTokenAccount(b58(spl.TOKEN_PROGRAM_ID), data), { mint: b58(mint), owner: b58(wallet) });
  assert.equal(parseTokenAccount(b58(other), data), null);
  assert.equal(parseTokenAccount(b58(spl.TOKEN_PROGRAM_ID), Buffer.alloc(82)), null);
});
