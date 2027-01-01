import assert from "node:assert/strict";
import { test } from "node:test";
import type { MultisigSnapshot, VaultInstruction } from "@authdiff/domain";
import { evaluate, type EvaluationInput } from "./evaluate.ts";
import { COUNCIL, DEMO_SCENARIOS, demoScenarios, DEVNET_USDC, POLICY, TOKENS } from "./fixtures.ts";
import { assessQuantum } from "./quantum.ts";

// Cualquier tilde, eñe o palabra muy común del español delata un texto sin traducir.
const SPANISH = /[áéíóúñ¿¡]|\b(de|del|el|los|las|que|sin|con|para|una|propuesta|l[ií]mite|firmas?|bóveda|nadie|cumple)\b/i;

function noSpanish(value: unknown) {
  const text = JSON.stringify(value);
  const match = SPANISH.exec(text);
  assert.equal(match, null, match ? `queda español: …${text.slice(Math.max(0, match.index - 60), match.index + 60)}…` : "");
}

const verdicts = (r: ReturnType<typeof evaluate>) => [r.verdict, ...r.findings.map((f) => `${f.ruleId}:${f.status}`)];

test("los escenarios de demostración en inglés no cambian el veredicto ni dejan español", () => {
  demoScenarios("en").forEach((input, i) => {
    const en = evaluate(input);
    assert.deepEqual(verdicts(en), verdicts(evaluate(DEMO_SCENARIOS[i]!)));
    noSpanish([en.subject.title, en.policy.name, en.summary, en.findings, en.coverage.limitations]);
  });
});

test("una transacción de bóveda en inglés", () => {
  const VAULT = "Vault11111111111111111111111111111111111111";
  const OTHER = "Other11111111111111111111111111111111111111";
  const instructions: VaultInstruction[] = [
    { kind: "SolTransfer", from: VAULT, to: OTHER, lamports: "2500000000" },
    { kind: "TokenTransfer", source: "s", destination: "d", destinationOwner: null, mint: DEVNET_USDC, amount: "1" },
    { kind: "TokenApprove", source: "s", delegate: OTHER, mint: DEVNET_USDC, amount: "1500000000" },
    { kind: "AuthorityChange", target: OTHER, role: "the mint authority", newAuthority: null },
    { kind: "ProgramUpgrade", program: OTHER, buffer: OTHER },
    { kind: "CloseAccount", account: OTHER, destination: OTHER },
    { kind: "Sensitive", description: "Allocates space" },
    { kind: "Unsupported", description: "instruction 8" },
  ];
  const input: EvaluationInput = {
    reportId: "r", createdAt: "2026-12-31T00:00:00Z",
    subject: { cluster: "devnet", multisig: COUNCIL.address, proposal: OTHER, transactionIndex: "1", title: "t" },
    policy: { ...POLICY, name: "Policy" }, before: COUNCIL, actions: [], tokens: TOKENS,
    stateCapture: { slot: 1, accounts: [], consistent: false }, scenario: "live",
    vault: { vaultIndex: 0, vault: VAULT, instructions },
    spendingLimitsUnknown: true,
  };
  const en = evaluate({ ...input, locale: "en" });
  assert.deepEqual(verdicts(en), verdicts(evaluate(input)));
  noSpanish([en.summary, en.findings, en.coverage.limitations]);
  assert.match(JSON.stringify(en.findings), /2\.5 SOL/);
});

test("el diagnóstico cuántico en inglés", () => {
  const snapshot: MultisigSnapshot = {
    ...structuredClone(COUNCIL), configAuthority: "Boss", timeLockSeconds: 60,
    spendingLimits: [{ address: "L", vaultIndex: 0, mint: DEVNET_USDC, amount: "10", period: "day", members: ["Out"], destinations: [] }],
  };
  for (const kind of ["ed25519", "program", "authdiff_guard"] as const) {
    const a = assessQuantum({ snapshot, kindOf: () => kind, limitsUnknown: true, locale: "en" });
    noSpanish([a.issues, a.plan]);
  }
});
