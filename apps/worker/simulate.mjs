// Worker de simulación de AuthDiff.
//
// Corre junto a un Surfpool que hace fork de la red (devnet o mainnet-beta).
// Nunca usa llaves reales: sustituye cada miembro por una llave de prueba con
// los MISMOS permisos, ejecuta la propuesta real en el fork y prueba
// operaciones concretas sobre el estado resultante. Cada rechazo lleva el
// error de Squads que lo produjo; un rechazo sin causa identificada se marca
// como tal y el motor no lo cuenta como evidencia.
//
// Requiere un fork NUEVO por verificación: el script sustituye llaves y no es
// idempotente sobre un fork ya usado (run.sh reinicia Surfpool).
// Uso: node simulate.mjs <multisig> <transactionIndex>  (RPC_URL=http://127.0.0.1:8899)
// Salida: JSON en stdout { ok, evidenceByRule, observedAfter, steps }.
import * as sq from "@sqds/multisig";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8899";
const conn = new Connection(RPC, "confirmed");
const NATIVE_SOL = "11111111111111111111111111111111";
const SEND = { skipPreflight: false, preflightCommitment: "confirmed" };

const [multisigArg, indexArg] = process.argv.slice(2);
if (!multisigArg || !/^\d+$/.test(indexArg ?? "")) {
  console.error("uso: node simulate.mjs <multisig> <transactionIndex>");
  process.exit(2);
}
const multisigPda = new PublicKey(multisigArg);
const txIndex = BigInt(indexArg);

const steps = [];
const evidenceByRule = {};
const step = (s) => steps.push(s);
const evidence = (rule, e) => {
  if (e.outcome === "rejected" && e.raw) steps.push(`Rechazo (${e.rejectionCause}): ${e.raw}`);
  const { raw, ...clean } = e;
  void raw;
  (evidenceByRule[rule] ??= []).push({ kind: "simulated_operation", simulated: true, ...clean });
};
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// ---------- utilidades de Surfpool ----------

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

async function setAccount(pubkey, info, data) {
  await rpc("surfnet_setAccount", [
    pubkey.toBase58(),
    { lamports: info.lamports, owner: info.owner.toBase58(), data: Buffer.from(data).toString("hex"), executable: false },
  ]);
}

async function chainTime() {
  const slot = await conn.getSlot("confirmed");
  return (await conn.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);
}

async function travelPast(seconds) {
  const target = (await chainTime()) + seconds + 120;
  await rpc("surfnet_timeTravel", [{ absoluteTimestamp: target * 1000 }]);
}

async function airdrop(pk, sol) {
  const sig = await conn.requestAirdrop(pk, Math.round(sol * LAMPORTS_PER_SOL));
  await conn.confirmTransaction(sig, "confirmed");
}

/** Escribe `data` conservando el tamaño original de la cuenta (Anchor tolera bytes sobrantes). */
function fit(data, size) {
  if (data.length >= size) return data;
  const out = Buffer.alloc(size);
  data.copy(out);
  return out;
}

// ---------- causa de rechazo ----------

function causeOf(err) {
  const logs = [err?.logs, err?.transactionLogs, err?.transactionError?.logs].find(Array.isArray) ?? [];
  const text = [String(err?.message ?? err), ...logs].join("\n");
  const anchor = text.match(/Error Code: (\w+)/);
  if (anchor) return anchor[1];
  const hex = text.match(/custom program error: 0x([0-9a-f]+)/i);
  if (hex) {
    const code = parseInt(hex[1], 16);
    const named = sq.generated.errorFromCode?.(code);
    return named ? named.name.replace(/Error$/, "") : `código ${code}`;
  }
  if (/InsufficientFundsForRent/.test(text)) return "InsufficientFundsForRent";
  if (/insufficient (funds|lamports)/i.test(text)) return "InsufficientFunds";
  return null;
}

async function attempt(fn) {
  try {
    await fn();
    return { outcome: "accepted" };
  } catch (e) {
    const logs = [e?.logs, e?.transactionLogs].find(Array.isArray) ?? [];
    const raw = [String(e?.message ?? e).split("\n")[0], ...logs.filter((l) => /error|failed/i.test(l))].join(" | ").slice(0, 500);
    return { outcome: "rejected", rejectionCause: causeOf(e) ?? "sin identificar", raw };
  }
}

// ---------- llaves sustitutas ----------

const shadows = new Map(); // real -> Keypair
const shadowOf = (real) => {
  const k = real.toBase58();
  if (!shadows.has(k)) shadows.set(k, Keypair.generate());
  return shadows.get(k);
};
const realOf = (pk) => {
  const s = pk.toBase58();
  for (const [real, kp] of shadows) if (kp.publicKey.toBase58() === s) return real;
  return s;
};

async function shadowMultisig() {
  const info = await conn.getAccountInfo(multisigPda);
  if (!info) throw new Error("El multisig no existe en el fork.");
  const [ms] = sq.accounts.Multisig.fromAccountInfo(info);
  const members = ms.members.map((m) => {
    const isShadow = [...shadows.values()].some((k) => k.publicKey.equals(m.key));
    return { key: isShadow ? m.key : shadowOf(m.key).publicKey, permissions: m.permissions };
  });
  // Squads busca miembros con búsqueda binaria: el invariante exige orden por bytes.
  members.sort((a, b) => Buffer.compare(a.key.toBuffer(), b.key.toBuffer()));
  const [data] = sq.accounts.Multisig.fromArgs({ ...ms, members }).serialize();
  await setAccount(multisigPda, info, fit(data, info.data.length));
  for (const kp of members.map((m) => [...shadows.values()].find((k) => k.publicKey.equals(m.key)))) {
    if (kp && (await conn.getBalance(kp.publicKey)) < 0.5 * LAMPORTS_PER_SOL) await airdrop(kp.publicKey, 1);
  }
  return { ...ms, members };
}

async function shadowSpendingLimit(address) {
  const info = await conn.getAccountInfo(address);
  if (!info) return null;
  const [sl] = sq.accounts.SpendingLimit.fromAccountInfo(info);
  const members = sl.members
    .map((m) => ([...shadows.values()].some((k) => k.publicKey.equals(m)) ? m : shadowOf(m).publicKey))
    .sort((a, b) => Buffer.compare(a.toBuffer(), b.toBuffer()));
  const [data] = sq.accounts.SpendingLimit.fromArgs({ ...sl, members }).serialize();
  await setAccount(address, info, fit(data, info.data.length));
  for (const m of members) {
    const kp = [...shadows.values()].find((k) => k.publicKey.equals(m));
    if (kp && (await conn.getBalance(m)) < 0.5 * LAMPORTS_PER_SOL) await airdrop(m, 1);
  }
  return { ...sl, members };
}

const has = (perm, mask) => (mask & perm) === perm;
const P = { initiate: 1, vote: 2, execute: 4 };
const withPerm = (ms, perm) =>
  ms.members.filter((m) => has(perm, m.permissions.mask)).map((m) => [...shadows.values()].find((k) => k.publicKey.equals(m.key))).filter(Boolean);

// ---------- 1. ejecutar la propuesta real en el fork ----------

const payer = Keypair.generate();
await airdrop(payer.publicKey, 20);

let ms = await shadowMultisig();
step(`Miembros sustituidos por ${ms.members.length} llaves de prueba con los mismos permisos.`);

const [txPda] = sq.getTransactionPda({ multisigPda, index: txIndex });
const [proposalPda] = sq.getProposalPda({ multisigPda, transactionIndex: txIndex });
const txInfo = await conn.getAccountInfo(txPda);
if (!txInfo) throw new Error("La transacción de configuración no existe.");
const [configTx] = sq.accounts.ConfigTransaction.fromAccountInfo(txInfo);
// Las acciones que nombran miembros existentes (RemoveMember) apuntan ahora a su sustituta.
{
  const actions = configTx.actions.map((a) =>
    a.__kind === "RemoveMember" && shadows.has(a.oldMember.toBase58())
      ? { ...a, oldMember: shadowOf(a.oldMember).publicKey }
      : a,
  );
  const [data] = sq.accounts.ConfigTransaction.fromArgs({ ...configTx, actions }).serialize();
  await setAccount(txPda, txInfo, fit(data, txInfo.data.length));
}
const addedLimits = configTx.actions
  .filter((a) => a.__kind === "AddSpendingLimit")
  .map((a) => sq.getSpendingLimitPda({ multisigPda, createKey: a.createKey })[0]);
const removedLimits = configTx.actions.filter((a) => a.__kind === "RemoveSpendingLimit").map((a) => a.spendingLimit);

const propInfo = await conn.getAccountInfo(proposalPda);
let status = propInfo ? sq.accounts.Proposal.fromAccountInfo(propInfo)[0].status.__kind : "Missing";
let executedHere = false;

if (status === "Executed") {
  step("La propuesta ya estaba ejecutada: se prueban las capacidades del estado actual.");
} else if (["Cancelled", "Rejected"].includes(status)) {
  step(`La propuesta está ${status}: no puede ejecutarse; se prueban las capacidades del estado actual.`);
} else {
  const voters = withPerm(ms, P.vote);
  const initiator = withPerm(ms, P.initiate)[0];
  const executor = withPerm(ms, P.execute)[0];
  const run = await attempt(async () => {
    if (status === "Missing") {
      await sq.rpc.proposalCreate({ connection: conn, feePayer: payer, creator: initiator, multisigPda, transactionIndex: txIndex, sendOptions: SEND });
      status = "Active";
    }
    if (status === "Draft") {
      await sq.rpc.proposalActivate({ connection: conn, feePayer: payer, member: initiator, multisigPda, transactionIndex: txIndex, sendOptions: SEND });
    }
    const current = sq.accounts.Proposal.fromAccountInfo(await conn.getAccountInfo(proposalPda))[0];
    let approvals = current.approved.length;
    for (const v of voters) {
      if (approvals >= ms.threshold) break;
      await sq.rpc.proposalApprove({ connection: conn, feePayer: payer, member: v, multisigPda, transactionIndex: txIndex, sendOptions: SEND });
      approvals++;
    }
    if (ms.timeLock > 0) await travelPast(ms.timeLock);
    await sq.rpc.configTransactionExecute({
      connection: conn,
      feePayer: payer,
      member: executor,
      rentPayer: payer,
      multisigPda,
      transactionIndex: txIndex,
      spendingLimits: [...addedLimits, ...removedLimits],
      sendOptions: SEND,
    });
  });
  executedHere = run.outcome === "accepted";
  evidence("state_consistency", {
    description: executedHere
      ? `La propuesta se ejecutó en el fork con ${ms.threshold} aprobaciones${ms.timeLock ? " tras la demora configurada" : ""}.`
      : "La propuesta no se pudo ejecutar en el fork.",
    outcome: run.outcome,
    ...(run.rejectionCause ? { rejectionCause: run.rejectionCause, raw: run.raw } : {}),
  });
  step(executedHere ? "Propuesta ejecutada en el fork." : `Ejecución rechazada: ${run.rejectionCause}.`);
}

// ---------- 2. estado resultante observado ----------

ms = await shadowMultisig(); // sustituye también a los miembros que entraron con la propuesta
const vaultIndex = 0;
const [vault] = sq.getVaultPda({ multisigPda, index: vaultIndex });
await airdrop(vault, 5);

const observedAfter = {
  threshold: ms.threshold,
  timeLockSeconds: ms.timeLock,
  voters: ms.members.filter((m) => has(P.vote, m.permissions.mask)).length,
  members: ms.members.map((m) => ({ address: realOf(m.key), mask: m.permissions.mask })),
  configAuthority: ms.configAuthority.equals(PublicKey.default) ? null : ms.configAuthority.toBase58(),
};

// ---------- 3. sondas sobre el estado resultante ----------

async function vaultProposal(index) {
  const creator = withPerm(ms, P.initiate)[0];
  const message = new TransactionMessage({
    payerKey: vault,
    recentBlockhash: (await conn.getLatestBlockhash()).blockhash,
    instructions: [SystemProgram.transfer({ fromPubkey: vault, toPubkey: Keypair.generate().publicKey, lamports: 1_000_000 })],
  });
  await sq.rpc.vaultTransactionCreate({
    connection: conn, feePayer: payer, multisigPda, transactionIndex: index, creator: creator.publicKey,
    vaultIndex, ephemeralSigners: 0, transactionMessage: message, signers: [creator], sendOptions: SEND,
  });
  await sq.rpc.proposalCreate({ connection: conn, feePayer: payer, creator, multisigPda, transactionIndex: index, sendOptions: SEND });
}

async function approveWith(index, n) {
  for (const v of withPerm(ms, P.vote).slice(0, n)) {
    await sq.rpc.proposalApprove({ connection: conn, feePayer: payer, member: v, multisigPda, transactionIndex: index, sendOptions: SEND });
  }
}

const execute = (index) =>
  sq.rpc.vaultTransactionExecute({
    connection: conn, feePayer: payer, multisigPda, transactionIndex: index,
    member: withPerm(ms, P.execute)[0].publicKey, signers: [withPerm(ms, P.execute)[0]], sendOptions: SEND,
  });

const nextIndex = async () => BigInt(sq.accounts.Multisig.fromAccountInfo(await conn.getAccountInfo(multisigPda))[0].transactionIndex.toString()) + 1n;

// 3a. Con una firma menos que el umbral no se mueve nada.
if (ms.threshold > 1 && withPerm(ms, P.vote).length >= ms.threshold - 1) {
  const i = await nextIndex();
  await vaultProposal(i);
  await approveWith(i, ms.threshold - 1);
  const r = await attempt(() => execute(i));
  evidence("min_threshold", {
    description: `Con ${ms.threshold - 1} ${ms.threshold - 1 === 1 ? "firma" : "firmas"} se intentó sacar 0,001 SOL de la bóveda.`,
    outcome: r.outcome,
    ...(r.rejectionCause ? { rejectionCause: r.rejectionCause } : {}),
  });
}

// 3b. Con exactamente el umbral: inmediato y tras la demora.
if (withPerm(ms, P.vote).length >= ms.threshold) {
  const i = await nextIndex();
  await vaultProposal(i);
  await approveWith(i, ms.threshold);
  const now = await attempt(() => execute(i));
  evidence("min_threshold", {
    description: `Con ${ms.threshold} ${ms.threshold === 1 ? "firma" : "firmas"} se intentó sacar 0,001 SOL de la bóveda sin esperar.`,
    outcome: now.outcome,
    ...(now.rejectionCause ? { rejectionCause: now.rejectionCause } : {}),
  });
  evidence("time_lock_range", {
    description:
      now.outcome === "accepted"
        ? "Una propuesta aprobada se ejecutó en el mismo momento: no hay tiempo para detectarla."
        : "Una propuesta aprobada no pudo ejecutarse antes de la demora.",
    outcome: now.outcome,
    ...(now.rejectionCause ? { rejectionCause: now.rejectionCause } : {}),
  });
  if (now.outcome === "rejected" && ms.timeLock > 0) {
    await travelPast(ms.timeLock);
    const later = await attempt(() => execute(i));
    evidence("time_lock_range", {
      description: "Tras avanzar el reloj del fork más allá de la demora, la misma propuesta se ejecutó.",
      outcome: later.outcome,
      ...(later.rejectionCause ? { rejectionCause: later.rejectionCause } : {}),
    });
  }
}

// 3c. Cada límite de gasto: a un destino nuevo y por encima del tope.
const limitAddresses = new Set(addedLimits.map((a) => a.toBase58()));
try {
  const accts = await conn.getProgramAccounts(sq.PROGRAM_ID, {
    filters: [{ memcmp: { offset: 8, bytes: multisigPda.toBase58() } }],
    dataSlice: { offset: 0, length: 0 },
  });
  for (const a of accts) limitAddresses.add(a.pubkey.toBase58());
} catch {
  step("El fork no permitió listar cuentas del programa; solo se prueban los límites que crea la propuesta.");
}
for (const r of removedLimits) limitAddresses.delete(r.toBase58());

for (const addr of limitAddresses) {
  const address = new PublicKey(addr);
  const info = await conn.getAccountInfo(address);
  if (!info || !info.data.subarray(0, 8).equals(Buffer.from(sq.accounts.spendingLimitDiscriminator))) continue;
  const sl = await shadowSpendingLimit(address);
  if (!sl || !sl.multisig.equals(multisigPda)) continue;
  const member = [...shadows.values()].find((k) => k.publicKey.equals(sl.members[0]));
  const native = sl.mint.toBase58() === NATIVE_SOL;
  // El tope del periodo es `amount`: remainingAmount guardado puede estar
  // desactualizado porque Squads lo reinicia al cambiar de periodo.
  const amountCap = BigInt(sl.amount.toString());
  const destination = Keypair.generate().publicKey;
  await airdrop(destination, 0.01); // exenta de renta: el resultado depende solo del límite
  let decimals = 9;
  if (!native) {
    const mintInfo = await conn.getAccountInfo(sl.mint);
    decimals = mintInfo?.data?.[44] ?? 0;
    const [vaultAta] = PublicKey.findProgramAddressSync(
      [vault.toBuffer(), mintInfo.owner.toBuffer(), sl.mint.toBuffer()],
      new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
    );
    try {
      await rpc("surfnet_setTokenAccount", [vault.toBase58(), sl.mint.toBase58(), { amount: Number(amountCap + 10n) }, mintInfo.owner.toBase58()]);
      await rpc("surfnet_setTokenAccount", [destination.toBase58(), sl.mint.toBase58(), { amount: 0 }, mintInfo.owner.toBase58()]);
    } catch (e) {
      evidence("spending_limits", {
        description: `No se pudo preparar saldo de ${short(sl.mint.toBase58())} en el fork para probar el límite ${short(addr)}.`,
        outcome: "rejected",
        rejectionCause: "sin identificar",
      });
      continue;
    }
    void vaultAta;
  } else {
    await airdrop(vault, Number(amountCap) / LAMPORTS_PER_SOL + 1);
  }
  const tokenProgram = native ? undefined : (await conn.getAccountInfo(sl.mint)).owner;
  // Instrucción construida a mano y simulada antes de enviar: el envoltorio de
  // errores del SDK oculta los logs en la ruta SPL.
  const use = async (amount) => {
    const ix = sq.instructions.spendingLimitUse({
      multisigPda, member: member.publicKey, spendingLimit: address,
      mint: native ? undefined : sl.mint, vaultIndex: sl.vaultIndex, amount: Number(amount), decimals, destination,
      tokenProgram,
    });
    const { blockhash } = await conn.getLatestBlockhash();
    const msg = new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: blockhash, instructions: [ix] }).compileToV0Message();
    const tx = new VersionedTransaction(msg);
    tx.sign([payer, member]);
    const sim = await conn.simulateTransaction(tx, { sigVerify: false });
    if (sim.value.err) {
      const err = new Error(`simulación: ${JSON.stringify(sim.value.err)}`);
      Object.defineProperty(err, "transactionLogs", { value: sim.value.logs ?? [] });
      throw err;
    }
    const sig = await conn.sendTransaction(tx);
    const conf = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight: (await conn.getLatestBlockhash()).lastValidBlockHeight }, "confirmed");
    // confirmTransaction no lanza si la transacción falló: hay que mirar err.
    if (conf.value.err) throw new Error(`confirmación: ${JSON.stringify(conf.value.err)}`);
  };
  const newDest = await attempt(() => use(1n));
  evidence("spending_limits", {
    description: `Un miembro del límite ${short(addr)} movió la unidad mínima a una dirección recién creada, sin propuesta.`,
    outcome: newDest.outcome,
    ...(newDest.rejectionCause ? { rejectionCause: newDest.rejectionCause, raw: newDest.raw } : {}),
  });
  if (amountCap < BigInt(Number.MAX_SAFE_INTEGER)) {
    const over = await attempt(() => use(amountCap + 1n));
    evidence("spending_limits", {
      description: `El mismo miembro intentó mover más que el tope del periodo del límite ${short(addr)}.`,
      outcome: over.outcome,
      ...(over.rejectionCause ? { rejectionCause: over.rejectionCause, raw: over.raw } : {}),
    });
  }
}

console.log(JSON.stringify({ ok: true, executedHere, evidenceByRule, observedAfter, steps }, null, 2));
