// Demo on-chain de authdiff-guard en devnet: crea un multisig de Squads cuyo
// config_authority es el guard, define la política y prueba los casos A–F.
// Devuelve solo datos públicos (direcciones y firmas) en guard-devnet.json.
//
// Uso: PROGRAM_ID=... PAYER=~/.config/solana/id.json node guard-demo.mjs
// Las llaves de los miembros se guardan en ./guard-members.json y nunca se suben al repo.
import * as sq from "@sqds/multisig";
import {
  Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram,
  Transaction, TransactionInstruction, sendAndConfirmTransaction,
} from "@solana/web3.js";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(process.env.PROGRAM_ID ?? "CmcE8AwybY3Jxekx1Hp58YEfDnFd4RmnSTdVudx9KykG");
const SQUADS = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
const PAYER_PATH = (process.env.PAYER ?? "~/.config/solana/id.json").replace(/^~/, homedir());
const MEMBERS_PATH = process.env.MEMBERS ?? "guard-members.json";
const conn = new Connection(RPC, "confirmed");
const log = (...a) => console.error(...a);

const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(PAYER_PATH, "utf8"))));
const disc = (name) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const change = {
  threshold: (n) => Buffer.concat([Buffer.from([0]), u16(n)]),
  timeLock: (s) => Buffer.concat([Buffer.from([1]), u32(s)]),
};

function errorOf(e) {
  const logs = e?.logs ?? e?.transactionLogs ?? [];
  const line = logs.find((l) => l.includes("Error Code:")) ?? String(e?.message ?? e);
  return line.match(/Error Code: (\w+)/)?.[1] ?? null;
}

async function send(ixs, signers) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = payer.publicKey; // el pagador cubre comisiones; los miembros solo firman
  return sendAndConfirmTransaction(conn, tx, [payer, ...signers.filter((s) => !s.publicKey.equals(payer.publicKey))], { commitment: "confirmed" });
}

// Miembros reutilizables entre corridas (solo en esta máquina).
const members = existsSync(MEMBERS_PATH)
  ? JSON.parse(readFileSync(MEMBERS_PATH, "utf8")).map((s) => Keypair.fromSecretKey(Uint8Array.from(s)))
  : Array.from({ length: 5 }, () => Keypair.generate());
writeFileSync(MEMBERS_PATH, JSON.stringify(members.map((m) => Array.from(m.secretKey))), { mode: 0o600 });

const program = await conn.getAccountInfo(PROGRAM_ID);
if (!program?.executable) throw new Error(`El programa ${PROGRAM_ID.toBase58()} no está desplegado en ${RPC}.`);

// El primer miembro paga la renta de las cuentas de propuesta: lo fondeamos poco.
const rentFund = 0.05 * LAMPORTS_PER_SOL;
if ((await conn.getBalance(members[0].publicKey)) < rentFund / 2) {
  await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: members[0].publicKey, lamports: rentFund })], []);
}

const createKey = Keypair.generate();
const [multisigPda] = sq.getMultisigPda({ createKey: createKey.publicKey });
const [guardPda] = PublicKey.findProgramAddressSync([Buffer.from("guard"), multisigPda.toBuffer()], PROGRAM_ID);
const [policyPda] = PublicKey.findProgramAddressSync([Buffer.from("policy"), multisigPda.toBuffer()], PROGRAM_ID);
const pendingPda = (i) => PublicKey.findProgramAddressSync([Buffer.from("change"), multisigPda.toBuffer(), u64(i)], PROGRAM_ID)[0];

const [programConfigPda] = sq.getProgramConfigPda({});
const programConfig = await sq.accounts.ProgramConfig.fromAccountAddress(conn, programConfigPda);
const createSig = await sq.rpc.multisigCreateV2({
  connection: conn, treasury: programConfig.treasury, createKey, creator: payer, multisigPda,
  configAuthority: guardPda, threshold: 3, timeLock: 172_800, rentCollector: null,
  members: members.map((m) => ({ key: m.publicKey, permissions: sq.types.Permissions.all() })),
});
log("multisig", multisigPda.toBase58());

const policySig = await send([new TransactionInstruction({
  programId: PROGRAM_ID,
  keys: [
    { pubkey: policyPda, isSigner: false, isWritable: true },
    { pubkey: multisigPda, isSigner: false, isWritable: false },
    { pubkey: payer.publicKey, isSigner: true, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ],
  data: Buffer.concat([disc("init_policy"), u16(3), u32(86_400), u32(604_800)]),
})], []);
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
    const signature = await send([new TransactionInstruction({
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
    return { outcome: "accepted", signature };
  } catch (e) {
    return { outcome: "rejected", rejectionCause: errorOf(e) ?? "sin identificar" };
  }
}

const cases = [];
const run = async (id, description, fn) => { const r = await fn(); cases.push({ id, description, ...r }); log(id, r.outcome, r.rejectionCause ?? ""); };

await run("A", "Bajar el umbral a 2 con 3 aprobaciones", () => proposeApproveExecute(1, change.threshold(2), members.slice(0, 3)));
await run("B", "Poner la demora en 0 segundos con 3 aprobaciones", () => proposeApproveExecute(2, change.timeLock(0), members.slice(0, 3)));
await run("C", "Poner la demora en 1 día con 3 aprobaciones", () => proposeApproveExecute(3, change.timeLock(86_400), members.slice(0, 3)));
await run("D", "Subir el umbral a 4 con solo 2 aprobaciones", () => proposeApproveExecute(4, change.threshold(4), members.slice(0, 2)));
await run("E", "Saltarse el guard con una transacción de configuración directa", async () => {
  try {
    await sq.rpc.configTransactionCreate({
      connection: conn, feePayer: payer, multisigPda, transactionIndex: 1n,
      creator: members[0].publicKey, actions: [{ __kind: "ChangeThreshold", newThreshold: 2 }], signers: [members[0]],
    });
    return { outcome: "accepted" };
  } catch (e) { return { outcome: "rejected", rejectionCause: errorOf(e) ?? "sin identificar" }; }
});
await run("F", "Usar una llave humana como config_authority", async () => {
  try {
    const ix = sq.generated.createMultisigChangeThresholdInstruction(
      { multisig: multisigPda, configAuthority: members[0].publicKey, rentPayer: payer.publicKey, systemProgram: SystemProgram.programId },
      { args: { newThreshold: 1, memo: null } },
    );
    await send([ix], [members[0]]);
    return { outcome: "accepted" };
  } catch (e) { return { outcome: "rejected", rejectionCause: errorOf(e) ?? "sin identificar" }; }
});

const finalMs = await sq.accounts.Multisig.fromAccountAddress(conn, multisigPda);
const result = {
  cluster: "devnet",
  createdAt: new Date().toISOString(),
  programId: PROGRAM_ID.toBase58(),
  multisig: multisigPda.toBase58(),
  guard: guardPda.toBase58(),
  policy: policyPda.toBase58(),
  policyRules: { minThreshold: 3, minTimeLockSeconds: 86_400, maxTimeLockSeconds: 604_800 },
  signatures: { createMultisig: createSig, initPolicy: policySig },
  cases,
  final: { threshold: finalMs.threshold, timeLockSeconds: finalMs.timeLock },
};
console.log(JSON.stringify(result, null, 2));
