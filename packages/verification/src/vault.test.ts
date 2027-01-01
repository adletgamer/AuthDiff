import assert from "node:assert/strict";
import { test } from "node:test";
import type { PolicyVersion, VaultInstruction } from "@authdiff/domain";
import { evaluate, type EvaluationInput } from "./evaluate.ts";
import { COUNCIL, DEVNET_USDC, POLICY, TOKENS } from "./fixtures.ts";

const VAULT = "Vau1tXc2vB8mLd3Ks1RfYe9Uj4Ao6Ti2Pe7nQxWzKab";
const PAY = "Pay1rA8nXc3vB7mLd2Ks9RfYe4Uj6Ao1Ti5Pe3nQxWz";
const EVIL = "Evi1tC1pZe5xD9oNf4Mu2ThAg6Wl8Cq3Vk7Rg5pSzYb";
const SOL = "11111111111111111111111111111111";

// Política con 3 de 5 y un día de demora, para que solo cuente lo que hace la transacción.
const compliant: EvaluationInput["before"] = {
  ...structuredClone(COUNCIL), threshold: 3, timeLockSeconds: 86_400, configAuthority: null, spendingLimits: [],
};
const policy: PolicyVersion = {
  ...POLICY,
  rules: { ...POLICY.rules, vaultTransactions: { allowedDestinations: [PAY], maxAmountByMint: { [DEVNET_USDC]: "100000000000", [SOL]: "10000000000" } } },
};

function run(instructions: VaultInstruction[], overrides: Partial<EvaluationInput> = {}) {
  return evaluate({
    reportId: "r", createdAt: "2026-12-31T00:00:00Z",
    subject: { cluster: "devnet", multisig: COUNCIL.address, proposal: PAY, transactionIndex: "1", title: "t" },
    policy, before: compliant, actions: [], tokens: TOKENS,
    stateCapture: { slot: 1, accounts: [], consistent: true }, scenario: "live",
    vault: { vaultIndex: 0, vault: VAULT, instructions },
    ...overrides,
  });
}
const usdc = (owner: string | null, amount: string): VaultInstruction => ({
  kind: "TokenTransfer", source: "src", destination: "dst", destinationOwner: owner, mint: DEVNET_USDC, amount,
});
const sol = (to: string, lamports: string): VaultInstruction => ({ kind: "SolTransfer", from: VAULT, to, lamports });
const rules = (r: ReturnType<typeof run>, status: string) => r.findings.filter((f) => f.status === status).map((f) => f.ruleId);

test("pago a un destino aprobado y dentro del máximo: PASS", () => {
  const r = run([usdc(PAY, "5000000000"), sol(PAY, "1000000000")]);
  assert.equal(r.verdict, "PASS", JSON.stringify(r.findings));
});

test("pago a un destino no aprobado: incumple", () => {
  const r = run([usdc(EVIL, "1")]);
  assert.equal(r.verdict, "POLICY_VIOLATION");
  assert.deepEqual(rules(r, "violation"), ["vault_transfer"]);
});

test("repartir el monto en varios pagos no esquiva el máximo", () => {
  const r = run([usdc(PAY, "60000000000"), usdc(PAY, "60000000000")]);
  assert.equal(r.verdict, "POLICY_VIOLATION");
  assert.match(r.findings.find((f) => f.status === "violation")!.message, /120\.000 USDC/);
});

test("sin reglas de bóveda, ningún pago da PASS", () => {
  const r = run([usdc(PAY, "1")], { policy: { ...policy, rules: { ...POLICY.rules, vaultTransactions: undefined } } });
  assert.equal(r.verdict, "REVIEW_REQUIRED");
});

test("un token sin máximo definido pide revisión", () => {
  const r = run([{ ...(usdc(PAY, "1") as Extract<VaultInstruction, { kind: "TokenTransfer" }>), mint: "OtraMint111111111111111111111111111111111" }]);
  assert.equal(r.verdict, "REVIEW_REQUIRED");
});

test("destino cuyo dueño no se pudo leer: inconcluso", () => {
  assert.equal(run([usdc(null, "1")]).verdict, "INCONCLUSIVE");
});

test("mover fondos entre cuentas de la propia bóveda no cuenta como salida", () => {
  assert.equal(run([usdc(VAULT, "999000000000000")]).verdict, "PASS");
});

test("delegar tokens y entregar una autoridad incumplen", () => {
  const approve = run([{ kind: "TokenApprove", source: "src", delegate: EVIL, mint: DEVNET_USDC, amount: "1" }]);
  assert.deepEqual(rules(approve, "violation"), ["vault_delegate"]);
  const authority = run([{ kind: "AuthorityChange", target: "mint", role: "autoridad de emisión", newAuthority: EVIL }]);
  assert.deepEqual(rules(authority, "violation"), ["vault_authority"]);
});

test("renunciar a una autoridad, actualizar un programa o quemar pide revisión", () => {
  for (const ix of [
    { kind: "AuthorityChange", target: "mint", role: "autoridad de emisión", newAuthority: null },
    { kind: "ProgramUpgrade", program: "prog", buffer: "buf" },
    { kind: "Sensitive", description: "Quema 5 unidades" },
  ] satisfies VaultInstruction[]) {
    assert.equal(run([ix]).verdict, "REVIEW_REQUIRED", ix.kind);
  }
});

test("cerrar una cuenta hacia un tercero incumple; hacia la bóveda no", () => {
  assert.equal(run([{ kind: "CloseAccount", account: "a", destination: EVIL }]).verdict, "POLICY_VIOLATION");
  assert.equal(run([{ kind: "CloseAccount", account: "a", destination: VAULT }]).verdict, "PASS");
});

test("una instrucción que no sabemos leer nunca da PASS", () => {
  const r = run([usdc(PAY, "1"), { kind: "Unsupported", description: "programa X" }]);
  assert.equal(r.verdict, "INCONCLUSIVE");
  assert.deepEqual(r.coverage.unsupported, ["programa X"]);
});

test("el multisig que aprueba el pago también debe cumplir la política", () => {
  const r = run([usdc(PAY, "1")], { before: { ...compliant, threshold: 1 } });
  assert.equal(r.verdict, "POLICY_VIOLATION");
});

test("la cobertura avisa que no se puede ver con qué se firma", () => {
  const r = run([sol(PAY, "1")]);
  assert.ok(r.coverage.limitations.some((l) => l.includes("durable nonce")));
  assert.ok(!r.coverage.limitations.some((l) => l.includes("Solo cubre la configuración")));
});
