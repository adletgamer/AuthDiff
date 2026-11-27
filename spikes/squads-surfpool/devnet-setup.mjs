// Crea en devnet los escenarios de la demo con cuentas propias (no de ningún protocolo real).
// Uso: RPC_URL=https://api.devnet.solana.com PAYER=~/.config/solana/id.json node devnet-setup.mjs
// Guarda las llaves de los miembros en ./devnet-members.json (no se sube al repo).
import * as sq from "@sqds/multisig";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");
const payerPath = (process.env.PAYER ?? "~/.config/solana/id.json").replace("~", homedir());
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(payerPath, "utf8"))));
const DEVNET_USDC = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const { Permissions, Period } = sq.types;

const keysFile = "devnet-members.json";
const saved = existsSync(keysFile) ? JSON.parse(readFileSync(keysFile, "utf8")) : {};
const kp = (name) => {
  if (!saved[name]) saved[name] = Array.from(Keypair.generate().secretKey);
  return Keypair.fromSecretKey(Uint8Array.from(saved[name]));
};
const members = [payer, kp("m1"), kp("m2"), kp("m3"), kp("m4")];
const newcomer = kp("newcomer");
const agent = kp("agent");
writeFileSync(keysFile, JSON.stringify(saved));

// Los miembros que firman necesitan un poco de SOL para pagar comisiones.
async function fund(pk, lamports = 20_000_000) {
  const bal = await conn.getBalance(pk);
  if (bal >= lamports) return;
  await sendAndConfirmTransaction(conn, new Transaction().add(
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: pk, lamports: lamports - bal }),
  ), [payer]);
}
for (const m of members.slice(1, 3)) await fund(m.publicKey);

const [programConfigPda] = sq.getProgramConfigPda({});
const programConfig = await sq.accounts.ProgramConfig.fromAccountAddress(conn, programConfigPda);

const createKey = kp("council-create");
const [multisigPda] = sq.getMultisigPda({ createKey: createKey.publicKey });
if (!(await conn.getAccountInfo(multisigPda))) {
  await sq.rpc.multisigCreateV2({
    connection: conn, treasury: programConfig.treasury, createKey, creator: payer, multisigPda,
    configAuthority: null, threshold: 3, timeLock: 172_800, rentCollector: null,
    members: members.map((m) => ({ key: m.publicKey, permissions: Permissions.all() })),
  });
}
console.log("council", multisigPda.toBase58());

const ms = await sq.accounts.Multisig.fromAccountAddress(conn, multisigPda);
let index = BigInt(ms.transactionIndex.toString());

async function propose(actions, memo) {
  index += 1n;
  await sq.rpc.configTransactionCreate({
    connection: conn, feePayer: payer, multisigPda, transactionIndex: index, creator: payer.publicKey, actions, memo,
  });
  await sq.rpc.proposalCreate({ connection: conn, feePayer: payer, multisigPda, transactionIndex: index, creator: payer });
  console.log(memo, "→ transacción", index.toString());
  return index;
}

const out = { council: multisigPda.toBase58(), transactions: {} };
out.transactions.driftLike = (await propose([
  { __kind: "RemoveMember", oldMember: members[4].publicKey },
  { __kind: "AddMember", newMember: { key: newcomer.publicKey, permissions: Permissions.all() } },
  { __kind: "ChangeThreshold", newThreshold: 2 },
  { __kind: "SetTimeLock", newTimeLock: 0 },
], "Rotar miembros y bajar umbral (escenario de demostración)")).toString();

out.transactions.agentLimit = (await propose([
  {
    __kind: "AddSpendingLimit",
    createKey: kp("limit-create").publicKey,
    vaultIndex: 0,
    mint: DEVNET_USDC,
    amount: 50_000_000_000,
    period: Period.Month,
    members: [agent.publicKey],
    destinations: [],
  },
], "Límite de gasto para el agente de pagos")).toString();

out.transactions.pass = (await propose([
  { __kind: "SetTimeLock", newTimeLock: 86_400 },
], "Ajustar la demora a 24 horas")).toString();

writeFileSync("devnet-scenarios.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out));
