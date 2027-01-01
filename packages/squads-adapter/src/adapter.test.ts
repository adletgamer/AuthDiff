import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as sq from "@sqds/multisig";
import { PublicKey, type AccountInfo, type Connection } from "@solana/web3.js";
import { evaluate, POLICY, TOKENS } from "@authdiff/verification";
import {
  AUTHDIFF_GUARD_PROGRAM_ID, captureMultisig, mapConfigActions, mapMultisig, mapSpendingLimit,
  NotASquadsMultisigError, permissionsFromMask, ProposalNotFoundError, sha256, signerKinds, SQUADS_V4_PROGRAM_ID,
} from "./index.ts";

const fx = JSON.parse(readFileSync(new URL("./fixtures/surfpool-capture.json", import.meta.url), "utf8"));
const info = (b64: string): AccountInfo<Buffer> => ({
  data: Buffer.from(b64, "base64"),
  owner: new PublicKey(SQUADS_V4_PROGRAM_ID),
  lamports: 1,
  executable: false,
});

test("decodifica el multisig real capturado en Surfpool", () => {
  const acc = sq.accounts.Multisig.fromAccountInfo(info(fx.accounts[0].base64))[0];
  const snap = mapMultisig(fx.multisig, acc);
  assert.equal(snap.threshold, 3);
  assert.equal(snap.timeLockSeconds, 0);
  assert.equal(snap.configAuthority, null);
  assert.equal(snap.members.length, 5);
  assert.ok(snap.members.every((m) => m.permissions.vote && m.permissions.initiate && m.permissions.execute));
});

test("decodifica la config transaction real y la traduce a acciones del dominio", () => {
  const cfg = sq.accounts.ConfigTransaction.fromAccountInfo(info(fx.accounts[1].base64))[0];
  const actions = mapConfigActions(fx.multisig, cfg.actions);
  assert.deepEqual(actions, [
    { kind: "ChangeThreshold", newThreshold: 2 },
    { kind: "SetTimeLock", newTimeLockSeconds: 0 },
  ]);
});

test("los hashes coinciden con los registrados en la captura", () => {
  for (const a of fx.accounts) assert.equal(sha256(Buffer.from(a.base64, "base64")), a.sha256);
});

test("de los bytes reales al veredicto: incumple la política", () => {
  const ms = sq.accounts.Multisig.fromAccountInfo(info(fx.accounts[0].base64))[0];
  const cfg = sq.accounts.ConfigTransaction.fromAccountInfo(info(fx.accounts[1].base64))[0];
  const report = evaluate({
    reportId: "rep_surfpool",
    createdAt: "2026-11-27T23:24:32Z",
    subject: { cluster: "localnet", multisig: fx.multisig, proposal: fx.accounts[1].address, transactionIndex: "1", title: "Captura real" },
    policy: POLICY,
    before: mapMultisig(fx.multisig, ms),
    actions: mapConfigActions(fx.multisig, cfg.actions),
    tokens: TOKENS,
    stateCapture: { slot: fx.slot, accounts: fx.accounts.map((a: { address: string; sha256: string }) => ({ address: a.address, sha256: a.sha256 })), consistent: true },
    scenario: "live",
  });
  assert.equal(report.verdict, "POLICY_VIOLATION");
  assert.deepEqual(
    report.findings.filter((f) => f.status === "violation").map((f) => f.ruleId).sort(),
    ["min_threshold", "time_lock_range"],
  );
});

test("máscara de permisos de Squads", () => {
  assert.deepEqual(permissionsFromMask(7), { initiate: true, vote: true, execute: true });
  assert.deepEqual(permissionsFromMask(2), { initiate: false, vote: true, execute: false });
});

test("el límite de gasto conserva el saldo sin gastar", () => {
  const key = new PublicKey(fx.multisig);
  const limit = mapSpendingLimit(fx.multisig, {
    vaultIndex: 0,
    mint: key,
    amount: 500,
    remainingAmount: 120,
    period: sq.types.Period.OneTime,
    members: [key],
    destinations: [],
  } as unknown as sq.accounts.SpendingLimit);
  assert.equal(limit.amount, "500");
  assert.equal(limit.remainingAmount, "120");
  assert.equal(limit.period, "one_time");
});

const conn = (account: AccountInfo<Buffer> | null, limits: () => Promise<unknown[]> = async () => []) => ({
  getAccountInfoAndContext: async () => ({ context: { slot: 7 }, value: account }),
  getProgramAccounts: limits,
}) as unknown as Connection;

test("captura un multisig real y avisa si no puede leer los límites", async () => {
  const ok = await captureMultisig(conn(info(fx.accounts[0].base64)), fx.multisig);
  assert.equal(ok.snapshot.threshold, 3);
  assert.equal(ok.slot, 7);
  assert.equal(ok.spendingLimitsRead, true);
  const sinLimites = await captureMultisig(
    conn(info(fx.accounts[0].base64), async () => { throw new Error("RPC"); }), fx.multisig);
  assert.equal(sinLimites.spendingLimitsRead, false);
});

test("rechaza cuentas que no son un multisig de Squads", async () => {
  await assert.rejects(captureMultisig(conn(null), fx.multisig), ProposalNotFoundError);
  await assert.rejects(captureMultisig(conn(info(fx.accounts[1].base64)), fx.multisig), NotASquadsMultisigError);
  const ajena = { ...info(fx.accounts[0].base64), owner: PublicKey.default };
  await assert.rejects(captureMultisig(conn(ajena), fx.multisig), NotASquadsMultisigError);
});

test("distingue llaves Ed25519, programas y el guard de ese multisig", () => {
  const kindOf = signerKinds(fx.multisig);
  const ms = sq.accounts.Multisig.fromAccountInfo(info(fx.accounts[0].base64))[0];
  assert.ok(ms.members.every((m) => kindOf(m.key.toBase58()) === "ed25519"));
  const seeds = [Buffer.from("guard"), new PublicKey(fx.multisig).toBuffer()];
  const guard = PublicKey.findProgramAddressSync(seeds, new PublicKey(AUTHDIFF_GUARD_PROGRAM_ID))[0];
  assert.equal(kindOf(guard.toBase58()), "authdiff_guard");
  assert.equal(kindOf(sq.getVaultPda({ multisigPda: new PublicKey(fx.multisig), index: 0 })[0].toBase58()), "program");
});
