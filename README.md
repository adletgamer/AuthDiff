# AuthDiff

Antes de firmar un cambio en tu multisig de Squads, AuthDiff te muestra quién podrá mover fondos, cambiar la configuración o gastar sin propuesta después del cambio, y si eso respeta la política de seguridad de tu equipo. Cada conclusión trae su evidencia y sus límites.

Proyecto para la Dev3pack Global Hackathon (27 al 29 de noviembre de 2026), sobre Solana.

## Estado

Todo lo que hay hoy es trabajo previo al evento (ver abajo). Los informes de la maqueta salen del motor de reglas real, aplicado a **escenarios de demostración** con direcciones inventadas. Todavía no lee propuestas de la red ni ejecuta simulaciones.

## Correr la maqueta

```bash
pnpm install
pnpm test     # tests del motor de reglas
pnpm dev      # http://localhost:3000
```

Requiere Node 22 o superior y pnpm.

## Estructura

```
apps/web                 Maqueta en Next.js
apps/worker              Esqueleto del worker de verificación
packages/domain          Tipos del producto
packages/verification    Motor de reglas determinista y escenarios de demostración
packages/api-contracts   Contratos de la API v1 (diseño)
packages/squads-adapter  Frontera con Squads v4 (interfaz)
programs/authdiff-guard  Programa Rust propuesto
docs/                    Arquitectura, sprints y estrategia
```

## Trabajo previo al evento vs. durante el evento

El corte es el commit `fdcf9b9` (27 de noviembre, inicio del evento): todo lo anterior es trabajo previo.

Antes del evento (20 al 26 de noviembre):

- Investigación, diseño visual y documentos de `docs/`.
- Estructura del monorepo, tipos de dominio y contratos de API.
- Motor de reglas determinista sobre configuraciones ya decodificadas, con tests.
- Maqueta web con escenarios de demostración.
- Spikes técnicos (Squads, Surfpool, CPI del guard), si se hacen, en ramas `spike/*`.

Durante el evento: lectura real de Squads en devnet, worker con Surfpool, programa `authdiff-guard`, persistencia en Supabase, MCP y video.

## Documentos

- [Arquitectura](docs/ARQUITECTURA.md)
- [Preparación antes del evento](docs/PREPARACION.md)
- [Plan por sprints](docs/SPRINTS.md)
- [Estrategia de jurado y partners](docs/ESTRATEGIA.md)
- [Programa authdiff-guard](programs/authdiff-guard/README.md)
