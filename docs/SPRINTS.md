# Plan por sprints

Hoy: viernes 20 de noviembre de 2026. Hackathon: 27 al 29 de noviembre. Bridge Accelerator: desde el 7 de diciembre. Horas en hora de Lima (UTC−5).

Regla del repo: todo lo hecho antes del 27 se declara en el README. El tag `hackathon-start` marca el corte.

## Sprint 0 — Preparación y validación (20 al 26 de noviembre)

Objetivo: llegar al 27 sin incógnitas técnicas y con evidencia de que el problema existe.

| Tarea | Criterio de aceptación |
| --- | --- |
| Preguntar a Dev3pack: rúbrica, requisito de programa Rust propio, deadline exacto, código previo permitido, track Perú | Respuestas guardadas en `docs/reglas.md` |
| Spikes S0-1 a S0-4 (Squads SDK, Surfpool, CPI del guard, Workflow + Sandbox) | Ver `docs/PREPARACION.md`; cada uno con resultado y decisión escritos |
| Cuentas, claves y conectores P1 a P14 | Ver `docs/PREPARACION.md` |
| 3 a 5 entrevistas con equipos que operan multisigs | Notas por entrevista: cómo revisan hoy, cuánto tardan, qué los preocupa |
| Cuenta de X del proyecto y primer post | Publicado; build in public durante el evento |
| Maqueta y motor de reglas (hecho) | `pnpm test` y `pnpm build` en verde |

## Sprint 1 — Caso vertical (viernes 27)

Objetivo: una propuesta real de Squads en devnet, una política versionada y un informe correcto.

| Tarea | Criterio de aceptación |
| --- | --- |
| Multisig de demostración en devnet con 5 miembros, umbral 3, demora 2 días | Direcciones en `docs/demo.md` |
| `squads-adapter`: leer multisig y decodificar la propuesta | Las acciones decodificadas coinciden con las creadas |
| Registrar el estado leído: slot, cuentas y sha256 | El informe muestra slot y hashes |
| Conectar el motor de reglas con datos reales | La propuesta de baja de umbral da "Incumple la política" con las 2 reglas |
| Supabase: tablas de organizaciones, políticas versionadas, trabajos e informes, con RLS | Un usuario de otra organización no puede leer el informe |

## Sprint 2 — Simulación, worker y programa on-chain (sábado 28)

| Tarea | Criterio de aceptación |
| --- | --- |
| Workflow de verificación con Surfpool en Vercel Sandbox, un sandbox por trabajo | La API responde 202 con un id; el workflow completa el trabajo |
| Operaciones simuladas antes y después del cambio | Evidencia `simulated_operation` con el control que causó cada rechazo |
| Un rechazo sin causa identificada no cuenta como evidencia | Test que lo comprueba |
| Idempotencia de los pasos del workflow | Forzar el reintento de un paso no duplica el informe |
| `authdiff-guard`: Policy, PendingChange y ejecución por CPI para `ChangeThreshold` y `SetTimeLock` | El guard rechaza en devnet la baja de umbral y acepta un cambio que cumple |
| Botón "Firmar un rechazo en Squads" con wallet | Voto de rechazo real en devnet |

## Sprint 3 — Distribución y entrega (domingo 29)

| Tarea | Criterio de aceptación |
| --- | --- |
| Servidor MCP con `create_verification`, `get_verification` y `get_report` sobre la misma API | Un cliente MCP obtiene el mismo veredicto que la web |
| Cobro con x402 (opcional si sobra tiempo) | Pago en USDC de devnet ligado a una solicitud idempotente |
| Feature freeze a las 12:00 | Nada nuevo después |
| Video de pitch (hasta 3 min) | Problema, usuario, validación, demo, equipo, visión |
| Demo técnica (2 a 3 min) | Cómo: Squads, Surfpool, guard on-chain, decisiones |
| README final con trabajo previo declarado, instrucciones y limitaciones | Un jurado puede correr la demo en 10 minutos |
| Entrega con al menos 2 horas de margen | Formulario enviado y enlaces probados en modo incógnito |

Guion del pitch (3 min):

1. El problema en una frase y el caso Drift.
2. Quién lo sufre y qué dijeron en las entrevistas.
3. Demo: la propuesta de baja de umbral, el veredicto y el guard que la bloquea.
4. Por qué Solana: Squads v4, Surfpool y un programa propio que hace cumplir la política.
5. Equipo y siguiente paso: pilotos y Bridge Accelerator.

## Sprint 4 — Después del evento (30 de noviembre al 6 de diciembre)

| Tarea | Criterio de aceptación |
| --- | --- |
| Video de avance semanal | Publicado |
| 2 pilotos con equipos entrevistados | Una verificación ejecutada sobre su multisig, con su permiso |
| CLI para CI | Bloquea un pipeline cuando una propuesta incumple la política |
| Postulación a Bridge Accelerator | Enviada antes del 7 de diciembre |

## Riesgos y contingencias

| Riesgo | Señal | Plan B | Límite para decidir |
| --- | --- | --- | --- |
| Surfpool no ejecuta la config transaction | Falla el spike | Validador local con el programa de Squads clonado | 25 de noviembre |
| El PDA no puede ser `config_authority` por CPI | Falla el spike del guard | Guard como miembro votante, declarando su límite | 25 de noviembre |
| Incompatibilidad web3.js 1.x y Kit | Errores de tipos o de runtime | Todo el adaptador en web3.js 1.x; Kit solo fuera | 24 de noviembre |
| No hay entrevistas | Nadie responde | Pedir a Superteam Perú y a mentores de Dev3pack | 26 de noviembre |
