# AuthDiff

Antes de firmar un cambio o un pago en tu multisig de Squads, AuthDiff te muestra quién podrá mover fondos, cambiar la configuración o gastar sin propuesta **después** del cambio, y si eso respeta la política de seguridad de tu equipo. Cada conclusión trae su evidencia y sus límites.

**Demo en vivo:** https://authdiff.vercel.app · Proyecto para la Dev3pack Global Hackathon (27 al 29 de noviembre de 2026), sobre Solana.

> **In English.** AuthDiff verifies the *effective capability* of a Squads v4 config change before anyone signs it. It reads the multisig and the pending config transaction from the chain, computes who will be able to approve, execute, change the config or spend without a proposal afterwards, and checks that against a team policy. It then executes the real proposal in a Surfpool fork with stand-in keys and probes concrete operations (threshold − 1, threshold, time lock, every spending limit), so each finding is backed by a simulated operation with the Squads error that rejected it. A deterministic rules engine — not a model — decides the verdict. The same report is served to humans on the web, to agents over MCP, and can be acted on by signing a `proposal_reject` with the member's wallet. An Anchor program, `authdiff-guard`, enforces the policy on-chain as the multisig's `config_authority`.

## Pruébalo en 1 minuto

1. Abre [esta verificación en devnet](https://authdiff.vercel.app/verificar?cluster=devnet&multisig=GyMyA4cXMDnLvwv88vXhvF76uCbm5ewd7u3V7f56BbWw&tx=1). Es un multisig real de devnet que agregó dos límites de gasto sin lista de destinos.
2. Lee el veredicto: **Incumple la política**, con las reglas incumplidas y la tabla "Quién podrá hacer qué".
3. Pulsa **Simular en un fork**. En menos de un minuto la evidencia muestra operaciones reales en un fork de devnet: con 1 firma se sacan fondos al instante, cada límite paga a una dirección recién creada sin propuesta, y Squads rechaza superar el tope con `SpendingLimitExceeded`.
4. Con [una propuesta activa](https://authdiff.vercel.app/verificar?cluster=devnet&multisig=BiMq8cEfYuEHVuoeiAGbyxgbGHCBhJeCYUwtdyVoZVDH&tx=1), el botón **Firmar un rechazo en Squads** pide a la wallet del miembro (Phantom, Solflare, Backpack) que vote en contra.

Para agentes, el mismo informe está en `https://authdiff.vercel.app/api/mcp` (ver [Agentes](https://authdiff.vercel.app/agentes)). El programa on-chain y sus casos están en [Guard on-chain](https://authdiff.vercel.app/guard).

## Qué hace

| Pieza | Qué hace | Dónde |
|---|---|---|
| Lectura de la red | Lee multisig, transacción y propuesta en una sola llamada y guarda el sha256 de cada cuenta. | `packages/squads-adapter` |
| Motor de reglas | Calcula el estado resultante y lo compara con la política. Hay 4 veredictos: PASS, POLICY_VIOLATION, REVIEW_REQUIRED e INCONCLUSIVE. Es determinista: no usa IA en la decisión. | `packages/verification` |
| Simulación en fork | Sustituye a los miembros por llaves de prueba con los mismos permisos, ejecuta la propuesta real en Surfpool y prueba operaciones. Un rechazo sin causa identificada no cuenta como evidencia. Si el fork no coincide con la predicción, el veredicto es INCONCLUSIVE. | `apps/worker/simulate.mjs` |
| Simulación bajo demanda | Cada verificación usa un fork efímero de Vercel Sandbox con Surfpool. La salida se valida con zod antes de llegar al motor. | `apps/web/lib/simulate-sandbox.ts` |
| Rechazo firmado | El servidor arma `proposal_reject` y verifica que la propuesta esté activa y que la wallet vote. La wallet solo firma. | `/api/v1/rejections`, `app/reject-button.tsx` |
| MCP | `verify_proposal` (con `simulate` opcional), `get_report` y `get_policy`, sobre el mismo informe que la web. | `/api/mcp` |
| API v1 | `POST /api/v1/verifications` con Idempotency-Key y `GET …/{id}/report`. | `apps/web/app/api/v1` |
| Programa on-chain | `authdiff-guard` (Anchor). Como `config_authority`, solo deja pasar cambios de umbral y de demora que cumplen la política y que aprobaron los votantes actuales. | `programs/authdiff-guard` |
| Pagos y autoridades | En transacciones de bóveda: destinos y máximos por propuesta, delegados, cambios de autoridad, actualizaciones de programas y cierres de cuentas. Un programa desconocido queda `INCONCLUSIVE`. | `packages/squads-adapter/src/vault.ts`, `packages/verification/src/vault.ts` |
| Preparación cuántica | En `/cuantico`: cuántas llaves Ed25519 bastan para mover fondos, qué impide rotarlas, en qué orden hacerlo, llaves compartidas entre multisigs y un CBOM en CycloneDX 1.6. No afirma que algo sea seguro: lo que firma un programa no se puede verificar desde la dirección. | `packages/verification/src/quantum.ts` |
| Cola persistente | `simulation_jobs` en Supabase con reclamo atómico, para un worker fuera de Vercel. | `apps/worker/poll.mjs`, `supabase/migrations` |

## Evidencia

- **CI** en cada PR: typecheck de 6 paquetes, 70 tests, `next build` y `cargo check` del guard.
- **Humo de producción** tras cada despliegue y una vez al día: `scripts/smoke.sh` recorre 16 flujos reales contra devnet.
- **Simulaciones reales** sobre devnet, guardadas en `apps/worker/fixtures/` y validadas contra el contrato en los tests.
- **Guard probado en Surfpool**, 6 casos:
  - cumplen y se aceptan: `SetTimeLock(86400)`;
  - el guard rechaza: umbral bajo la política (`ThresholdBelowPolicy`), demora 0 (`TimeLockBelowPolicy`) y solo 2 aprobaciones (`NotEnoughApprovals`);
  - Squads rechaza: el intento directo (`NotSupportedForControlled`) y una llave humana como autoridad (`Unauthorized`).

  Detalle en [docs/SPIKES.md](docs/SPIKES.md).

## Correr en local

```bash
pnpm install
pnpm test        # motor, adaptador y contratos
pnpm typecheck
pnpm dev         # http://localhost:3000
```

Requiere Node 22 o superior y pnpm 10. La simulación necesita Surfpool (`apps/worker/run.sh`) o la variable `AUTHDIFF_SANDBOX_SIM=1` con acceso a Vercel Sandbox. Las variables están en [.env.example](.env.example).

Esa variante necesita un sandbox base persistente llamado `authdiff-spikes` (o el de `AUTHDIFF_SIM_SANDBOX`) en el mismo proyecto de Vercel, con Surfpool 1.8.0 en `~/.local/bin` y, en `/vercel/worker`, `@solana/web3.js` 1.98.4 y `@sqds/multisig` 2.1.4 instalados. Si su snapshot vence, la simulación deja de responder.

## Límites conocidos

- Cubre la configuración de Squads v4, sus límites de gasto y las transacciones de bóveda con System, SPL Token, Token-2022, cuentas asociadas y el cargador de programas. No cubre lotes (batch) ni simula transacciones de bóveda: no ve lo que un programa hace por dentro.
- No puede saber si la transacción que firma cada miembro usa un durable nonce.
- El rechazo firmado funciona solo en devnet.
- Las operaciones simuladas usan firmantes hipotéticos: prueban qué permite la configuración, no que los titulares hayan aprobado.
- El programa `authdiff-guard` está probado en Surfpool; su despliegue en devnet depende de fondos en el pagador.
- La persistencia de informes en producción requiere la clave de servicio de Supabase en Vercel. Sin ella, la web y el MCP funcionan sin guardar informes.

## Trabajo previo al evento y durante el evento

El corte es el commit `fdcf9b9` (27 de noviembre, inicio del evento). Antes: investigación, diseño, estructura del monorepo, tipos, contratos y el motor de reglas sobre escenarios de demostración. Durante el evento: lectura real de Squads, el programa `authdiff-guard`, la simulación en fork, la simulación bajo demanda, el rechazo firmado, el MCP, Supabase y el CI. El historial de PRs muestra el orden.

## Documentos

- [Guion de demo](docs/DEMO.md)
- [Checklist de entrega](docs/ENTREGA.md)
- [Arquitectura](docs/ARQUITECTURA.md)
- [Spikes y resultados](docs/SPIKES.md)
- [Programa authdiff-guard](programs/authdiff-guard/README.md)
- [Estrategia de jurado y partners](docs/ESTRATEGIA.md)
