# Resultados de los spikes

Ejecutados el 27 de noviembre de 2026 en un Vercel Sandbox (iad1, 4 vCPU) con Solana CLI 3.1.10, Anchor 1.1.2 (anchor-lang 1.2.2), Surfpool 1.8.0 y `@sqds/multisig` 2.1.4.

| Spike | Pregunta | Resultado | Decisión |
| --- | --- | --- | --- |
| S0-1 | ¿El SDK de Squads lee y decodifica una config transaction? | Sí. `ChangeThreshold(2)` y `SetTimeLock(0)` decodificados desde bytes reales | `squads-adapter` usa `@sqds/multisig` 2.1.4 con `@solana/web3.js` 1.98.4 |
| S0-2 | ¿Surfpool ejecuta una config transaction de Squads en un fork de devnet? | Sí. Crear, aprobar con 3 de 5 y ejecutar tomó 1,7 s en total | Surfpool con `--network devnet` es el entorno de simulación |
| S0-3 | ¿Un PDA de un programa Anchor puede ser `config_authority` y cambiar la configuración por CPI? | Sí. Ver tabla siguiente | `authdiff-guard` queda como diseño definitivo |
| S0-4 | ¿Sandbox arranca Surfpool rápido? | Surfpool arranca en menos de 8 s una vez instalado. Instalar el toolchain completo tarda varios minutos | Usar snapshot del sandbox con Surfpool ya instalado |

## authdiff-guard en Surfpool

Multisig controlado 3 de 5, demora inicial de 2 días, `config_authority` = PDA `["guard", multisig]`. Política: umbral ≥ 3, demora entre 1 y 7 días.

| Caso | Resultado |
| --- | --- |
| A. Bajar el umbral a 2, con 3 aprobaciones | Rechazado: `ThresholdBelowPolicy` (6008) |
| B. Demora de 0 segundos, con 3 aprobaciones | Rechazado: `TimeLockBelowPolicy` (6010) |
| C. Demora de 1 día, con 3 aprobaciones | Aceptado; el multisig queda con 86.400 s |
| D. Umbral 4 con solo 2 aprobaciones | Rechazado: `NotEnoughApprovals` (6006) |
| E. Saltarse el guard con una config transaction | Squads lo rechaza: `NotSupportedForControlled` (6020) |
| F. Una llave humana firmando como config_authority | Squads lo rechaza: `Unauthorized` (6004) |

Program ID: `CmcE8AwybY3Jxekx1Hp58YEfDnFd4RmnSTdVudx9KykG`. El keypair del programa está solo en el sandbox; no se sube al repo.

## Evidencia de rechazo con causa

La prueba negativa del S0-2 (ejecutar con 1 aprobación cuando el umbral es 2) falló con `InvalidProposalStatus` (6008) en `config_transaction_execute.rs:87`. El motor puede leer el `Error Code` del log y registrarlo como `rejectionCause`.

## Reproducir

```bash
surfpool start --network devnet --no-tui &
cd spikes/squads-surfpool && npm install && node spike.mjs
anchor build && solana program deploy target/deploy/authdiff_guard.so \
  --program-id target/deploy/authdiff_guard-keypair.json -u http://127.0.0.1:8899
PROGRAM_ID=<id> node ../guard-e2e/e2e.mjs   # desde spikes/squads-surfpool
```

## S2-1 · Simulación en fork con llaves sustitutas (27-nov-2026)

`apps/worker/simulate.mjs` sobre Surfpool 1.8.0 (fork de devnet), con un fork nuevo por verificación (`run.sh`).
Los miembros reales se sustituyen por llaves de prueba con los mismos permisos (ordenadas por bytes, como exige
Squads), la propuesta real se ejecuta en el fork y luego se prueban operaciones concretas.

| Propuesta | Resultado en el fork | Sondas |
|---|---|---|
| BiMq…ZVDH #1 (RemoveMember + ChangeThreshold) | Ejecutada con 1 aprobación; observado umbral 1, 2 votantes = predicción | 1 firma saca fondos al instante; demora 0 s |
| GyMy…BbWw #1 (2× AddSpendingLimit, ya ejecutada) | Se prueba el estado actual | Ambos límites pagan a una dirección recién creada sin propuesta; superar el tope del periodo → `SpendingLimitExceeded` (6026) |

Errores encontrados y corregidos: miembros sin ordenar → `NotAMember`; `RemoveMember` con la llave real → reescribir la
ConfigTransaction; fork reutilizado entre corridas → fork nuevo obligatorio; el SDK oculta los logs en la ruta SPL →
instrucción construida a mano y simulada; `confirmTransaction` no lanza si falla → revisar `err`; tope tomado de
`remainingAmount` desactualizado → usar `amount`. Salidas en `apps/worker/fixtures/`.
