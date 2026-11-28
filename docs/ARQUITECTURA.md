# Arquitectura de AuthDiff

Actualizado: 24 de noviembre de 2026. Estado de cada pieza al final.

## Resumen

AuthDiff tiene tres capas:

1. **Verificación off-chain**: lee una propuesta de Squads v4, la ejecuta en un fork aislado con Surfpool, prueba qué puede hacer cada autoridad antes y después del cambio, y compara contra una política versionada.
2. **Cumplimiento on-chain** (`authdiff-guard`): un programa Anchor que hace cumplir en la cadena la parte determinista de la política.
3. **Distribución**: app web, API, MCP para agentes y CLI para CI.

```mermaid
flowchart LR
    subgraph Clientes
      UI[App web]
      MCP[Cliente MCP]
      CLI[CLI / CI]
    end
    subgraph Vercel
      API[API Next.js /v1]
      MCPS[Servidor MCP /mcp]
      WF[Vercel Workflow: run de verificación]
      SBX[Vercel Sandbox: Surfpool aislado por trabajo]
    end
    subgraph Supabase
      DB[(Postgres + RLS)]
      ST[Storage: evidencias]
      AU[Auth]
    end
    RPC[Helius RPC devnet]
    SQ[Squads v4]
    G[authdiff-guard]

    UI --> API
    MCP --> MCPS --> API
    CLI --> API
    API --> AU
    API --> DB
    API -->|start| WF
    WF -->|1 leer y decodificar| RPC
    WF -->|2 simular| SBX
    SBX -->|fork copy-on-read| RPC
    WF -->|3 evaluar y guardar| DB
    WF --> ST
    G -->|CPI como config_authority| SQ
    UI -->|firmar con wallet| SQ
```

## Decisiones

| # | Decisión | Por qué | Alternativa | Cuándo revisarla |
| --- | --- | --- | --- | --- |
| D1 | Monorepo pnpm, TypeScript estricto | Ya existe; un solo `pnpm test` y `pnpm build` | Turborepo | Si los builds pasan de 2 min |
| D2 | Next.js 16 (App Router) en Vercel para web, API y MCP | Una base de código, despliegue con un push, conector de Vercel ya conectado | API separada en Hono | Nunca en la hackathon |
| D3 | **Vercel Workflow** orquesta cada verificación como un run con pasos | Reintentos, persistencia y observabilidad sin escribir cola, lease ni heartbeat. Es GA | Supabase Queues + worker Docker en Railway o Fly (diseño anterior) | Si el spike S0-4 falla |
| D4 | **Vercel Sandbox** ejecuta Surfpool, un microVM Firecracker por trabajo | Aislamiento por trabajo sin administrar servidores. Hobby: hasta 45 min por sesión y 10 en paralelo; Pro: 24 h | Contenedor propio con un Surfpool por puerto | Si el arranque del sandbox pasa de 60 s |
| D5 | Surfpool con fork copy-on-read contra devnet | Usa cuentas reales sin snapshots manuales; es el validador por defecto de Anchor | LiteSVM con cuentas clonadas | Si no ejecuta config transactions de Squads |
| D6 | `@sqds/multisig` 2.1.4 aislado en `squads-adapter` | Depende de `@solana/web3.js` 1.x, `bn.js` y beet; el resto del código usa `@solana/kit` 8 | Decodificar con Codama desde el IDL de Squads | Si choca con Kit en runtime |
| D7 | Supabase: Postgres con RLS por organización, Auth y Storage | Sponsor de Dev3pack; un solo proveedor para datos, sesiones y evidencias | Neon + Auth.js | No en la hackathon |
| D8 | Motor de reglas determinista en `packages/verification` | Misma entrada, mismo informe; la IA nunca decide | — | — |
| D9 | `authdiff-guard` en Anchor, con CPI a Squads firmando con un PDA | Es la pieza on-chain propia y hace cumplir la política, no solo informa | Guard como miembro votante (más débil) | Si el spike S0-3 falla |
| D10 | MCP con `@modelcontextprotocol/sdk` 1.32, transporte Streamable HTTP en `/mcp` | Estándar actual; comparte auth y límites con la API | Endpoints HTTP sin MCP | — |
| D11 | Wallet: `@solana/wallet-adapter-react` | Compatible con las transacciones web3.js 1.x que arma el SDK de Squads | Wallet Standard con Kit | Después de la hackathon |
| D12 | x402 (`@x402/core` y `@x402/svm` 2.32) con facilitador Kora | Cobro por consulta para agentes | Sin cobro | Solo si sobra tiempo el domingo |
| D13 | Helius como RPC de devnet | El RPC público de devnet limita lecturas y forks | Triton, QuickNode | — |

## Flujo de una verificación

1. `POST /v1/verifications` con `Idempotency-Key`. La API valida con zod, obtiene la organización de la sesión o API key, guarda la fila y lanza el workflow. Responde 202 con el id.
2. **Paso `capture`**: lee el multisig, la propuesta y la config transaction con `getMultipleAccounts` (hasta 100 por llamada). Guarda slot, bytes y sha256 de cada cuenta.
3. **Paso `decode`**: convierte la config transaction en `ConfigAction[]`. Lo desconocido queda como `Unsupported`.
4. **Paso `simulate`** (en Sandbox): levanta Surfnet con fork de devnet, aprueba y ejecuta la propuesta con firmantes simulados, e intenta las operaciones de cada capacidad antes y después. Devuelve evidencia `simulated_operation` con el control que causó cada rechazo.
5. **Paso `evaluate`**: llama a `evaluate()` con la política versionada y la evidencia.
6. **Paso `persist`**: guarda informe y evidencias; después marca el trabajo como `completed`. La clave de idempotencia impide duplicados si el paso se reintenta.

Un error de simulación termina en `INCONCLUSIVE`, nunca en `PASS`.

## Programa on-chain: authdiff-guard

Detalle en `programs/authdiff-guard/README.md`. Dos hallazgos que el pitch debe asumir:

- Squads desaconseja los multisigs controlados para la mayoría de los casos, porque la `config_authority` cambia la configuración sin consenso. El guard convierte esa autoridad en una que **sí exige consenso y además política**. Hay que explicarlo así, o el jurado lo leerá como un riesgo.
- Squads tiene un programa nuevo, Smart Account, con políticas programables. El MVP apunta a Squads v4, que es el más usado. Smart Account queda en el roadmap: la verificación off-chain aplica igual.

## Seguridad

- El cliente elige un cluster permitido; nunca manda una URL RPC.
- La organización sale de la sesión o la API key, nunca del cuerpo.
- RLS en todas las tablas; la service role solo existe en el servidor y en el workflow.
- Las propuestas, IDL y documentos son datos no confiables. Ningún texto de ellos llega a un modelo de IA como instrucción.
- El Sandbox no recibe claves reales: solo keypairs efímeros de simulación.
- Cantidades en unidades mínimas como string entero; nada de números decimales de JavaScript.

## Versiones de referencia (npm, 24 de noviembre de 2026)

| Paquete | Versión |
| --- | --- |
| next | 16.4.6 |
| react / react-dom | 19.3.1 |
| @sqds/multisig | 2.1.4 (usa @solana/web3.js ^1.70) |
| @solana/kit | 8.6.0 |
| @solana/surfpool | 1.7.0 |
| @modelcontextprotocol/sdk | 1.32.2 |
| @supabase/supabase-js | 2.119.2 |
| @vercel/sandbox | 4.1.0 |
| @x402/core, @x402/svm | 2.32.0 |
| @anchor-lang/core (cliente TS de Anchor 1.x) | 1.2.2 |
| litesvm | 1.6.2 |

Toolchain Rust: el instalador oficial de Solana (`curl --proto '=https' --tlsv1.2 -sSfL https://solana-install.solana.workers.dev | bash`) instala Rust, Solana CLI, Anchor, Surfpool y Node. En Windows, dentro de WSL2.

## Veredictos

| Veredicto | Etiqueta | Cuándo |
| --- | --- | --- |
| `PASS` | Cumple las comprobaciones | Todas las propiedades soportadas y solicitadas se comprobaron |
| `POLICY_VIOLATION` | Incumple la política | Hay evidencia de una propiedad que contradice una regla |
| `REVIEW_REQUIRED` | Requiere revisión | Aparece una capacidad sin regla |
| `INCONCLUSIVE` | No concluyente | Faltan cuentas, hay instrucciones no soportadas o falla la reproducción |

## Identidad visual

Calcita `#F2F4F1`, pizarra `#18262B`, índigo `#3D3A9E`. Los estados se distinguen por icono, etiqueta y borde. En paneles oscuros el texto va en calcita (índigo sobre pizarra da 1,70:1).

## Estado

| Pieza | Estado |
| --- | --- |
| `packages/domain`, `packages/verification` | Hecho, 6 tests |
| `packages/api-contracts` | Contratos zod |
| `apps/web` | Maqueta con escenarios de demostración |
| `supabase/migrations/0001_init.sql` | Escrito, sin aplicar |
| `packages/squads-adapter` | Interfaz; spike S0-1 |
| Workflow + Sandbox | Pendiente; spike S0-4 |
| `programs/authdiff-guard` | Diseño; spike S0-3 |
