import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SimulationResultSchema } from "./index.ts";

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../apps/worker/fixtures/${name}`, import.meta.url), "utf8"));

test("las simulaciones reales de Surfpool cumplen el contrato", () => {
  for (const name of ["sim-BiMq-tx1.json", "sim-GyMy-tx1.json"]) {
    const parsed = SimulationResultSchema.safeParse(fixture(name));
    assert.ok(parsed.success, `${name}: ${parsed.success ? "" : parsed.error.message}`);
  }
});

test("rechaza salida del worker con forma inesperada", () => {
  const good = fixture("sim-GyMy-tx1.json");
  const bad = [
    { ...good, evidenceByRule: { regla_inventada: [] } },
    { ...good, observedAfter: { ...good.observedAfter, threshold: -1 } },
    { ...good, evidenceByRule: { min_threshold: [{ kind: "decoded_instruction", simulated: true, description: "x", outcome: "accepted" }] } },
    { ...good, observedAfter: { ...good.observedAfter, configAuthority: "no-es-base58!" } },
  ];
  for (const b of bad) assert.equal(SimulationResultSchema.safeParse(b).success, false);
});
