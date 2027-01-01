import assert from "node:assert/strict";
import { test } from "node:test";
import type { MultisigSnapshot, SpendingLimitSnapshot } from "@authdiff/domain";
import { assessQuantum, sharedSigners, toCbom, type SignerKind } from "./quantum.ts";

const ALL = { initiate: true, vote: true, execute: true };
const VOTE = { initiate: false, vote: true, execute: false };

function ms(over: Partial<MultisigSnapshot> = {}): MultisigSnapshot {
  return {
    address: "Multi",
    threshold: 3,
    timeLockSeconds: 0,
    configAuthority: null,
    members: ["A", "B", "C", "D", "E"].map((address) => ({ address, permissions: ALL })),
    spendingLimits: [],
    ...over,
  };
}

function limit(over: Partial<SpendingLimitSnapshot> = {}): SpendingLimitSnapshot {
  return {
    address: "Lim", vaultIndex: 0, mint: "Mint", amount: "100", remainingAmount: "40", period: "day",
    members: ["A"], destinations: [], ...over,
  };
}

const kinds = (program: string[] = [], guard?: string) => (a: string): SignerKind =>
  a === guard ? "authdiff_guard" : program.includes(a) ? "program" : "ed25519";

const run = (snapshot: MultisigSnapshot, k = kinds(), limitsUnknown = false) =>
  assessQuantum({ snapshot, kindOf: k, limitsUnknown });

const codes = (a: ReturnType<typeof run>) => a.issues.map((i) => i.code);

test("3 de 5 con llaves normales: bastan 3 y hay que reemplazar 3 votantes", () => {
  const a = run(ms());
  assert.deepEqual(a.keysNeeded, { proposal: 3, spendingLimit: null, configAuthority: null });
  assert.equal(a.weakest, 3);
  assert.equal(a.level, "exposed");
  assert.equal(a.votersToReplace, 3);
});

test("los permisos de iniciar y ejecutar cuentan en el mínimo de llaves", () => {
  const members = [
    { address: "A", permissions: VOTE }, { address: "B", permissions: VOTE },
    { address: "I", permissions: { initiate: true, vote: false, execute: false } },
    { address: "X", permissions: { initiate: false, vote: false, execute: true } },
  ];
  assert.equal(run(ms({ threshold: 2, members })).keysNeeded.proposal, 4);
  const sinEjecutor = members.filter((m) => m.address !== "X");
  assert.equal(run(ms({ threshold: 2, members: sinEjecutor })).keysNeeded.proposal, null);
  const unoHaceTodo = [...members, { address: "T", permissions: ALL }];
  assert.equal(run(ms({ threshold: 2, members: unoHaceTodo })).keysNeeded.proposal, 2);
});

test("un límite de gasto baja el mínimo a una llave, aunque su miembro no esté en el multisig", () => {
  const a = run(ms({ spendingLimits: [limit({ members: ["Fuera"] }), limit({ address: "L2", amount: "50" })] }));
  assert.equal(a.keysNeeded.spendingLimit, 1);
  assert.equal(a.weakest, 1);
  assert.deepEqual(a.oneKeyAmounts, { Mint: "150" });
  assert.ok(codes(a).includes("limit-members"));
  assert.ok(a.keys.some((k) => k.address === "Fuera" && !k.isMember && k.limits === 1));
});

test("un límite de un solo uso ya gastado, o sin miembros Ed25519, no cuenta", () => {
  assert.equal(run(ms({ spendingLimits: [limit({ period: "one_time", remainingAmount: "0" })] })).keysNeeded.spendingLimit, null);
  assert.equal(run(ms({ spendingLimits: [limit({ members: ["P"] })] }), kinds(["P"])).keysNeeded.spendingLimit, null);
});

test("una autoridad de configuración Ed25519 es una sola llave", () => {
  const a = run(ms({ configAuthority: "Jefe" }));
  assert.equal(a.keysNeeded.configAuthority, 1);
  assert.equal(a.weakest, 1);
  assert.ok(codes(a).includes("config-key"));
});

test("con firmantes controlados por programas no se afirma que esté seguro", () => {
  const a = run(ms(), kinds(["A", "B", "C"]));
  assert.equal(a.keysNeeded.proposal, null);
  assert.equal(a.weakest, null);
  assert.equal(a.level, "undetermined");
  assert.equal(a.votersToReplace, 0);
});

test("si no se pudieron leer los límites, no es concluyente", () => {
  const a = run(ms(), kinds(), true);
  assert.equal(a.level, "undetermined");
  assert.equal(a.keysNeeded.proposal, 3);
  assert.ok(codes(a).includes("limits-unknown"));
});

test("el guard de AuthDiff impide migrar y se dice primero", () => {
  const a = run(ms({ configAuthority: "Guard" }), kinds([], "Guard"));
  assert.equal(a.canRotate, "no");
  assert.equal(a.issues[0]!.code, "guard-blocks");
  assert.match(a.plan[0]!, /guard/i);
});

test("sin firmante de repuesto se avisa y el plan pide agregarlo", () => {
  const a = run(ms({ threshold: 5 }));
  assert.ok(codes(a).includes("no-spare"));
  assert.ok(a.plan.some((p) => /repuesto/.test(p)));
  assert.ok(!codes(run(ms())).includes("no-spare"));
});

test("las llaves compartidas entre multisigs se ordenan por cuántos cubren", () => {
  const uno = run(ms());
  const dos = run(ms({ address: "Otro", threshold: 1, members: [{ address: "A", permissions: ALL }, { address: "Z", permissions: ALL }] }));
  assert.deepEqual(sharedSigners([uno, dos]), [{ address: "A", kind: "ed25519", multisigs: ["Multi", "Otro"] }]);
});

test("el CBOM lista cada llave una vez, con su algoritmo y sin nivel cuántico", () => {
  const list = [run(ms()), run(ms({ address: "Otro" }), kinds(["B"]))];
  const bom = toCbom(list, { timestamp: "2026-12-31T00:00:00Z", serialNumber: "urn:uuid:00000000-0000-4000-8000-000000000000" });
  assert.equal(bom.bomFormat, "CycloneDX");
  assert.equal(bom.specVersion, "1.6");
  const refs = bom.components.map((c) => c["bom-ref"]);
  assert.equal(new Set(refs).size, refs.length);
  const algorithm = bom.components[0]!;
  assert.equal(algorithm.cryptoProperties.algorithmProperties!.nistQuantumSecurityLevel, 0);
  // B es Ed25519 en el primero y la clasificación es por dirección: aparece una sola vez.
  assert.equal(bom.components.filter((c) => c.name === "B").length, 1);
});
