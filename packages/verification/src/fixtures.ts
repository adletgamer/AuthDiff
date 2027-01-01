// Escenarios de demostración. Direcciones inventadas para devnet: no
// corresponden a ningún protocolo real. El primero está inspirado en el tipo
// de cambio descrito en el incidente de Drift (abril de 2026), sin reproducir
// su configuración exacta.
import type { MultisigSnapshot, PolicyVersion, StateCapture, Locale } from "@authdiff/domain";
import type { EvaluationInput, TokenInfo } from "./evaluate.ts";

export const DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

export const TOKENS: Record<string, TokenInfo> = {
  [DEVNET_USDC]: { symbol: "USDC", decimals: 6 },
};

const vote = { initiate: true, vote: true, execute: true };

export const COUNCIL: MultisigSnapshot = {
  address: "SCou9vTq2hZr8LdAem5pXw1yKc3nUf7GbJ4sQe6R4hTd",
  threshold: 3,
  timeLockSeconds: 172_800,
  configAuthority: null,
  members: [
    { address: "7xKpN2c8VtYb4wQm1LrH5sZd9EfGj3UaPo6Ti8Ke3fQa", permissions: vote },
    { address: "9bWm3Rt7YqLp2ZxC8vNd5Hs1KfJe4Ug6Ao0Bi9Tr2mWs", permissions: vote },
    { address: "4gHt8Nq2WpXc6ZvB1mLd7Ks3RfYe9Uj5Ao2Ti4Pe8nQx", permissions: vote },
    { address: "6pLx2Vb9NtQr4ZsC7mKd1Hw8YfGe3Uj5Ao9Ti6Re1kZy", permissions: vote },
    { address: "2qRw7Mc4XtYb9ZpN1vLd6Hs3KfJe8Ug2Ao5Bi7Tr4hVp", permissions: vote },
  ],
  spendingLimits: [],
};

export const POLICY: PolicyVersion = {
  policyId: "pol_council",
  version: 4,
  name: "Política del Security Council",
  rules: {
    minThreshold: 3,
    minTimeLockSeconds: 86_400,
    maxTimeLockSeconds: 604_800,
    allowedConfigAuthorities: [],
    spendingLimits: {
      requireDestinationAllowlist: true,
      allowedDestinations: [
        "Pay1rA8nXc3vB7mLd2Ks9RfYe4Uj6Ao1Ti5Pe3nQxWz",
        "Pay2sB9oYd4wC8nMe3Lt1SgZf5Vk7Bp2Uj6Qf4oRyXa",
        "Pay3tC1pZe5xD9oNf4Mu2ThAg6Wl8Cq3Vk7Rg5pSzYb",
      ],
      maxAmountByMint: { [DEVNET_USDC]: "10000000000" },
      maxAmount30dByMint: { [DEVNET_USDC]: "50000000000" },
    },
    vaultTransactions: {
      allowedDestinations: [
        "Pay1rA8nXc3vB7mLd2Ks9RfYe4Uj6Ao1Ti5Pe3nQxWz",
        "Pay2sB9oYd4wC8nMe3Lt1SgZf5Vk7Bp2Uj6Qf4oRyXa",
        "Pay3tC1pZe5xD9oNf4Mu2ThAg6Wl8Cq3Vk7Rg5pSzYb",
      ],
      // 100.000 USDC y 100 SOL por propuesta.
      maxAmountByMint: { [DEVNET_USDC]: "100000000000", "11111111111111111111111111111111": "100000000000" },
    },
  },
};

const capture: StateCapture = {
  slot: null,
  accounts: [{ address: COUNCIL.address, sha256: null }],
  consistent: true,
};

/** Escenario 1: baja de umbral y demora a cero junto con cambio de miembros. */
export const councilMigration: EvaluationInput = {
  reportId: "rep_demo_council",
  createdAt: "2026-11-27T15:00:00Z",
  subject: {
    cluster: "devnet",
    multisig: COUNCIL.address,
    proposal: "Prop47eXc2vB8mLd3Ks1RfYe9Uj4Ao6Ti2Pe7nQxWzK",
    transactionIndex: "47",
    title: "Rotar miembros del Security Council y ajustar umbral",
  },
  policy: POLICY,
  before: COUNCIL,
  actions: [
    { kind: "RemoveMember", address: "2qRw7Mc4XtYb9ZpN1vLd6Hs3KfJe8Ug2Ao5Bi7Tr4hVp" },
    {
      kind: "AddMember",
      member: { address: "8nYt5Wc1QpLr7ZsB3mKd9Hv2XfGe6Uj4Ao1Ti3Re5jMn", permissions: vote },
    },
    { kind: "ChangeThreshold", newThreshold: 2 },
    { kind: "SetTimeLock", newTimeLockSeconds: 0 },
  ],
  tokens: TOKENS,
  stateCapture: capture,
  scenario: "demo",
};

/** Escenario 2: límite de gasto para un agente de pagos. */
export const agentSpendingLimit: EvaluationInput = {
  reportId: "rep_demo_agent",
  createdAt: "2026-11-27T15:20:00Z",
  subject: {
    cluster: "devnet",
    multisig: COUNCIL.address,
    proposal: "Prop48fYd3wC9nMe4Lt2SgZf1Vk5Bp7Uj3Qf8oRyXaL",
    transactionIndex: "48",
    title: "Límite de gasto para el agente de pagos",
  },
  policy: POLICY,
  before: COUNCIL,
  actions: [
    {
      kind: "AddSpendingLimit",
      spendingLimit: {
        address: "SpLm1tA8nXc3vB7mLd2Ks9RfYe4Uj6Ao1Ti5Pe3nQxW",
        vaultIndex: 0,
        mint: DEVNET_USDC,
        amount: "50000000000",
        period: "month",
        members: ["AgPy4kR8nXc3vB7mLd2Ks9RfYe4Uj6Ao1Ti5Pe39wLm"],
        destinations: [],
      },
    },
  ],
  tokens: TOKENS,
  stateCapture: capture,
  scenario: "demo",
};

/** Escenario 3: cambio que cumple la política. */
export const timeLockAdjustment: EvaluationInput = {
  reportId: "rep_demo_pass",
  createdAt: "2026-11-27T15:40:00Z",
  subject: {
    cluster: "devnet",
    multisig: COUNCIL.address,
    proposal: "Prop49gZe4xD1oNf5Mu3ThAg2Wl6Cq8Vk4Rg9pSzYbM",
    transactionIndex: "49",
    title: "Ajustar la demora a 24 horas",
  },
  policy: POLICY,
  before: COUNCIL,
  actions: [{ kind: "SetTimeLock", newTimeLockSeconds: 86_400 }],
  tokens: TOKENS,
  stateCapture: capture,
  scenario: "demo",
};

export const DEMO_SCENARIOS = [councilMigration, agentSpendingLimit, timeLockAdjustment];

const ENGLISH_TITLES: Record<string, string> = {
  rep_demo_council: "Rotate Security Council members and adjust the threshold",
  rep_demo_agent: "Spending limit for the payments agent",
  rep_demo_pass: "Set the delay to 24 hours",
};

/** Los escenarios de demostración en el idioma pedido. */
export function demoScenarios(locale: Locale = "es"): EvaluationInput[] {
  if (locale === "es") return DEMO_SCENARIOS;
  return DEMO_SCENARIOS.map((s) => ({
    ...s,
    locale,
    subject: { ...s.subject, title: ENGLISH_TITLES[s.reportId] ?? s.subject.title },
    policy: { ...s.policy, name: "Security Council policy" },
  }));
}
