// Spike S0-3: authdiff-guard como config_authority de un multisig de Squads v4.
// Requiere el programa desplegado en el RPC (Surfpool) y PROGRAM_ID en el entorno.
import * as sq from "@sqds/multisig";
import {
  Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram,
  Transaction, TransactionInstruction, sendAndConfirmTransaction,
} from "@solana/web3.js";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8899";
const PROGRAM_ID = new PublicKey(process.env.PROGRAM_ID);
const SQUADS = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
const conn = new Connection(RPC, "confirmed");
const log = (...a) => console.log(...a);

const disc = (name) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const change = {
  threshold: (n) => Buffer.concat([Buffer.from([0]), u16(n)]),
  timeLock: (s) => Buffer.concat([Buffer.from([1]), u32(s)]),
};

async function airdrop(pk, sol = 5) {
  const sig = await conn.requestAirdrop(pk, sol * LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, "confirmed");
}

function errorOf(e) {
  const logs = e?.logs ?? e?.transactionLogs ?? [];
  const line = logs.find((l) => l.includes("Error Code:")) ?? String(e?.message ?? e);
  const m = line.match(/Error Code: (\w+)/);
  return { code: m?.[1] ?? null, line: line.slice(0, 220) };
}

async function send(ixs, signers) {
  const tx = new Transaction().add(...ixs);
  return sendAndConfirmTransaction(conn, tx, signers, { commitment: "confirmed" });
}

const members = Array.from({ length: 5 }, () => Keypair.generate());
for (const m of members) await airdrop(m.publicKey);
const createKey = Keypair.generate();
const [multisigPda] = sq.getMultisigPda({ createKey: createKey.publicKey });
const [guardPda] = PublicKey.findProgramAddressSync([Buffer.from("guard"), multisigPda.toBuffer()], PROGRAM_ID);
const [policyPda] = PublicKey.findProgramAddressSync([Buffer.from("policy"), multisigPda.toBuffer()], PROGRAM_ID);
const pendingPda = (i) =>
  PublicKey.findProgramAddressSync([Buffer.from("change"), multisigPda.toBuffer(), u64(i)], PROGRAM_ID)[0];

const [programConfigPda] = sq.getProgramConfigPda({});
const programConfig = await sq.accounts.ProgramConfig.fromAccountAddress(conn, programConfigPda);
await sq.rpc.multisigCreateV2({
  connection: conn, treasury: programConfig.treasury, createKey, creator: members[0], multisigPda,
  configAuthority: guardPda, threshold: 3, timeLock: 172_800, rentCollector: null,
  members: members.map((m) => ({ key: m.publicKey, permissions: sq.types.Permissions.all() })),
});
log("multisig controlado", multisigPda.toBase58(), "config_authority = guard", guardPda.toBase58());

// Política: umbral >= 3, demora entre 1 día y 7 días.
await send([new TransactionInstruction({
  programId: PROGRAM_ID,
  keys: [
    { pubkey: policyPda, isSigner: false, isWritable: true },
    { pubkey: multisigPda, isSigner: false, isWritable: false },
    { pubkey: members[0].publicKey, isSigner: true, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ],
  data: Buffer.concat([disc("init_policy"), u16(3), u32(86_400), u32(604_800)]),
})], [members[0]]);
log("política creada");

async function proposeApproveExecute(index, changeBytes, approvers) {
  const pending = pendingPda(index);
  await send([new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: pending, isSigner: false, isWritable: true },
      { pubkey: policyPda, isSigner: false, isWritable: false },
      { pubkey: multisigPda, isSigner: false, isWritable: false },
      { pubkey: approvers[0].publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([disc("propose_change"), u64(index), changeBytes]),
  })], [approvers[0]]);
  for (const m of approvers.slice(1)) {
    await send([new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: pending, isSigner: false, isWritable: true },
        { pubkey: multisigPda, isSigner: false, isWritable: false },
        { pubkey: m.publicKey, isSigner: true, isWritable: false },
      ],
      data: disc("approve_change"),
    })], [m]);
  }
  try {
    const sig = await send([new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: pending, isSigner: false, isWritable: true },
        { pubkey: policyPda, isSigner: false, isWritable: false },
        { pubkey: multisigPda, isSigner: false, isWritable: true },
        { pubkey: guardPda, isSigner: false, isWritable: false },
        { pubkey: SQUADS, isSigner: false, isWritable: false },
        { pubkey: approvers[0].publicKey, isSigner: true, isWritable: false },
      ],
      data: disc("execute_change"),
    })], [approvers[0]]);
    return { outcome: "accepted", signature: sig };
  } catch (e) {
    return { outcome: "rejected", ...errorOf(e) };
  }
}

const results = {};
results.A_umbral_2 = await proposeApproveExecute(1, change.threshold(2), members.slice(0, 3));
results.B_demora_0 = await proposeApproveExecute(2, change.timeLock(0), members.slice(0, 3));
results.C_demora_1_dia = await proposeApproveExecute(3, change.timeLock(86_400), members.slice(0, 3));
results.D_pocas_aprobaciones = await proposeApproveExecute(4, change.threshold(4), members.slice(0, 2));

// Intentos de saltarse el guard.
try {
  await sq.rpc.configTransactionCreate({
    connection: conn, feePayer: members[0], multisigPda, transactionIndex: 1n,
    creator: members[0].publicKey, actions: [{ __kind: "ChangeThreshold", newThreshold: 2 }],
  });
  results.E_config_tx_directa = { outcome: "accepted" };
} catch (e) { results.E_config_tx_directa = { outcome: "rejected", ...errorOf(e) }; }

try {
  const ix = sq.generated.createMultisigChangeThresholdInstruction(
    { multisig: multisigPda, configAuthority: members[0].publicKey, rentPayer: members[0].publicKey, systemProgram: SystemProgram.programId },
    { args: { newThreshold: 1, memo: null } },
  );
  await send([ix], [members[0]]);
  results.F_llave_humana_como_autoridad = { outcome: "accepted" };
} catch (e) { results.F_llave_humana_como_autoridad = { outcome: "rejected", ...errorOf(e) }; }

const finalMs = await sq.accounts.Multisig.fromAccountAddress(conn, multisigPda);
results.final = { threshold: finalMs.threshold, timeLock: finalMs.timeLock };
for (const [k, v] of Object.entries(results)) log(k, JSON.stringify(v));
writeFileSync("guard-result.json", JSON.stringify(results, null, 2));
