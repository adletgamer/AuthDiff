// Spike S0-1 + S0-2: Squads v4 sobre Surfpool (fork de devnet).
// Crea un multisig 3 de 5, propone ChangeThreshold(2) + SetTimeLock(0),
// lo aprueba con 3 miembros, lo ejecuta y decodifica todo.
import * as multisig from "@sqds/multisig";
import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8899";
const conn = new Connection(RPC, "confirmed");
const { Permissions } = multisig.types;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

async function airdrop(pk, sol = 10) {
  const sig = await conn.requestAirdrop(pk, sol * LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, "confirmed");
}

const out = {};
const creator = Keypair.generate();
const members = Array.from({ length: 5 }, () => Keypair.generate());
await airdrop(creator.publicKey);
for (const m of members.slice(0, 3)) await airdrop(m.publicKey, 1);
log("airdrops ok");

const [programConfigPda] = multisig.getProgramConfigPda({});
const programConfig = await multisig.accounts.ProgramConfig.fromAccountAddress(conn, programConfigPda);
log("treasury", programConfig.treasury.toBase58());

const createKey = Keypair.generate();
const [multisigPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
await multisig.rpc.multisigCreateV2({
  connection: conn,
  treasury: programConfig.treasury,
  createKey,
  creator,
  multisigPda,
  configAuthority: null,
  threshold: 3,
  members: members.map((m) => ({ key: m.publicKey, permissions: Permissions.all() })),
  timeLock: 0,
  rentCollector: null,
  sendOptions: { skipPreflight: false },
});
log("multisig", multisigPda.toBase58());

const transactionIndex = 1n;
await multisig.rpc.configTransactionCreate({
  connection: conn,
  feePayer: members[0],
  multisigPda,
  transactionIndex,
  creator: members[0].publicKey,
  actions: [
    { __kind: "ChangeThreshold", newThreshold: 2 },
    { __kind: "SetTimeLock", newTimeLock: 0 },
  ],
});
await multisig.rpc.proposalCreate({ connection: conn, feePayer: members[0], multisigPda, transactionIndex, creator: members[0] });
log("config tx + proposal creados");

const [txPda] = multisig.getTransactionPda({ multisigPda, index: transactionIndex });
const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex });

// Captura antes de ejecutar: lo que leería AuthDiff.
const before = await conn.getMultipleAccountsInfoAndContext([multisigPda, txPda, proposalPda]);
out.capture = {
  slot: before.context.slot,
  accounts: [multisigPda, txPda, proposalPda].map((pk, i) => ({
    address: pk.toBase58(),
    sha256: before.value[i] ? sha(before.value[i].data) : null,
    base64: before.value[i]?.data.toString("base64"),
  })),
};
const cfgTx = multisig.accounts.ConfigTransaction.fromAccountInfo(before.value[1])[0];
out.decodedActions = cfgTx.actions.map((a) => JSON.parse(JSON.stringify(a)));
log("acciones decodificadas", JSON.stringify(out.decodedActions));

for (const m of members.slice(0, 3)) {
  await multisig.rpc.proposalApprove({ connection: conn, feePayer: m, multisigPda, transactionIndex, member: m });
}
await multisig.rpc.configTransactionExecute({
  connection: conn,
  feePayer: members[0],
  multisigPda,
  transactionIndex,
  member: members[0],
  rentPayer: members[0],
});
const after = await multisig.accounts.Multisig.fromAccountAddress(conn, multisigPda);
out.after = { threshold: after.threshold, timeLock: after.timeLock, members: after.members.length };
log("después", JSON.stringify(out.after));

// Prueba negativa: con umbral 2, un nuevo cambio aprobado por 1 miembro no debe ejecutarse.
const idx2 = 2n;
await multisig.rpc.configTransactionCreate({
  connection: conn, feePayer: members[0], multisigPda, transactionIndex: idx2,
  creator: members[0].publicKey, actions: [{ __kind: "ChangeThreshold", newThreshold: 1 }],
});
await multisig.rpc.proposalCreate({ connection: conn, feePayer: members[0], multisigPda, transactionIndex: idx2, creator: members[0] });
await multisig.rpc.proposalApprove({ connection: conn, feePayer: members[0], multisigPda, transactionIndex: idx2, member: members[0] });
try {
  await multisig.rpc.configTransactionExecute({
    connection: conn, feePayer: members[0], multisigPda, transactionIndex: idx2, member: members[0], rentPayer: members[0],
  });
  out.negative = { outcome: "accepted" };
} catch (e) {
  const logs = e?.logs ?? e?.transactionLogs ?? [];
  out.negative = { outcome: "rejected", message: String(e?.message ?? e).slice(0, 300), logs: logs.slice(-6) };
}
log("negativa", JSON.stringify(out.negative));

writeFileSync("spike-result.json", JSON.stringify(out, null, 2));
log("OK");
