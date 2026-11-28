# Preparación antes del 27 de noviembre

Objetivo: que el viernes 27 solo haya que ejecutar el plan de desarrollo. Cada ítem dice quién lo hace y cómo se comprueba.

## Cuentas, conectores y claves

| # | Qué | Quién | Estado | Comprobación |
| --- | --- | --- | --- | --- |
| P1 | Repo `adletgamer/AuthDiff` conectado a la sesión | Claude | Hecho | Clon y build en verde |
| P2 | Conector de Supabase (organización `adletgamer's projects`, vía Vercel) | Ya conectado | Hecho | Lista los proyectos |
| P3 | Proyecto Supabase nuevo `authdiff` en `us-east-1` (cerca de Vercel `iad1`) | Claude, con tu permiso | Pendiente | Migración `0001_init.sql` aplicada y advisors sin errores |
| P4 | Conector de Vercel (equipo `adletgamer's projects`) | Ya conectado | Hecho | Lista el equipo |
| P5 | Proyecto Vercel `authdiff` enlazado al repo, raíz `apps/web` | Tú (importar el repo en el dashboard) o Claude | Pendiente | Preview desplegado |
| P6 | Plan de Vercel: confirmar si es Hobby o Pro | Tú | Pendiente | Hobby basta: Sandbox con sesiones de 45 min y 10 en paralelo |
| P7 | API key gratuita de Helius para devnet | Tú (dashboard.helius.dev) | Pendiente | `HELIUS_DEVNET_RPC_URL` en Vercel y `.env.local` |
| P8 | Wallet de navegador (Phantom o Solflare) en devnet | Tú | Pendiente | Puede firmar en devnet |
| P9 | SOL de devnet (≈10) para desplegar el guard y crear el multisig | Tú (faucet.solana.com) | Pendiente | `solana balance` en devnet |
| P10 | USDC de devnet para el escenario de límite de gasto | Tú (faucet.circle.com) | Pendiente | Saldo en la wallet |
| P11 | Toolchain en WSL2: instalador oficial de Solana | Tú | Pendiente | `rustc`, `solana`, `anchor`, `surfpool`, `node` responden |
| P12 | pnpm en WSL (`corepack enable`) | Tú | Pendiente | `pnpm -v` |
| P13 | Cuenta de X del proyecto para build in public | Tú | Pendiente | Primer post publicado |
| P14 | Preguntas a Dev3pack (rúbrica, programa Rust obligatorio, deadline, código previo) | Tú, en Telegram o FAQ | Pendiente | Respuestas en `docs/reglas.md` |

No hace falta ningún conector nuevo. GitHub, Supabase y Vercel ya están conectados. Helius, faucets y wallet se gestionan desde sus webs y no tienen conector.

## Spikes técnicos (Sprint 0)

Van en ramas `spike/*`, se declaran en el README y deciden la arquitectura.

| # | Pregunta | Fecha límite | Si falla |
| --- | --- | --- | --- |
| S0-1 | ¿`@sqds/multisig` 2.1.4 lee y decodifica una config transaction de devnet, conviviendo con Kit 8? | 25 nov | Todo el adaptador en web3.js 1.x |
| S0-2 | ¿Surfpool (Kit plugin o CLI) ejecuta una config transaction de Squads en un fork de devnet? | 25 nov | LiteSVM con cuentas clonadas |
| S0-3 | ¿Un PDA de un programa Anchor puede ser `config_authority` y ejecutar `ChangeThreshold` por CPI? ¿El crate de Squads compila con la versión de Anchor instalada? | 26 nov | CPI armada a mano; si tampoco, guard como miembro votante |
| S0-4 | ¿Vercel Sandbox arranca Surfpool y responde en menos de 60 s, orquestado por un Workflow? | 26 nov | Worker Docker en Railway o Fly con Supabase Queues |

## Lo que dejo listo yo (sin esperar)

- Arquitectura y decisiones: `docs/ARQUITECTURA.md`.
- Esquema SQL con RLS: `supabase/migrations/0001_init.sql`.
- Variables de entorno: `.env.example`.
- Plan por sprints: `docs/SPRINTS.md`.

## Lo que necesito que me confirmes

1. Permiso para hacer commit y push de todo a una rama y abrir PR.
2. Permiso para crear el proyecto Supabase `authdiff` y aplicar la migración.
3. Si quieres que cree yo el proyecto en Vercel o lo importas tú.
4. Tu plan de Vercel (Hobby o Pro).
