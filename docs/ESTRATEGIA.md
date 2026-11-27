# Estrategia para Dev3pack Global Hackathon

Actualizado: 20 de noviembre de 2026. Hackathon: 27 al 29 de noviembre de 2026.

## Qué valoran los jurados de hackathons globales de Solana

Dev3pack no ha publicado su rúbrica. Lo siguiente sale de lo que publican Colosseum (que organiza las hackathons globales de la Solana Foundation) y las guías de Superteam. Úsalo como hipótesis hasta tener la rúbrica oficial.

| Qué miran | Cómo lo cubrimos en AuthDiff |
| --- | --- |
| Un problema real con usuarios reales: tracción, conversaciones con usuarios o feedback | 3 a 5 conversaciones con equipos que operan multisigs, con una cita o captura por cada una (con permiso) |
| Mercado y por qué importa | Drift (abril de 2026, unos USD 285M) como caso; lista de protocolos que usan Squads |
| Profundidad técnica: integración con Solana, lógica on-chain, arquitectura | Programa Rust propio (ver `programs/authdiff-guard`), simulación en Surfpool, decodificación real de Squads v4 |
| Ventaja específica de Solana: un proyecto que funciona igual en cualquier cadena no impresiona | Squads v4, cuentas de Solana, durable nonces y Surfpool son nativos de Solana |
| Equipo: quién construye y por qué | Perfil de ciberseguridad y Web3 del equipo en el pitch |
| Video de pitch de hasta 3 minutos, como pitch de startup y no como demo | Guion en `docs/SPRINTS.md`, Sprint 3 |
| Demo técnica de 2 a 3 minutos sobre el cómo | Grabación del escenario de demostración y del programa on-chain |
| Seguir construyendo después del evento | Plan del Sprint 4 y postulación a Bridge Accelerator (desde el 7 de diciembre) |

Errores frecuentes que evitamos: pasarse del tiempo de video, usar buzzwords en lugar de sustancia, no explicar la integración con Solana, no dar acceso a repo y videos, y entregar algo técnicamente interesante pero difícil de entender.

Fuentes: [Colosseum, Perfecting Your Hackathon Submission](https://blog.colosseum.com/perfecting-your-hackathon-submission/), [Superteam DE, Submission & Pitching](https://superteamde.gitbook.io/superteamde/hackathon-hub/submission-and-pitching), [Superteam NL](https://nl.superteam.fun/colosseum) (build in public como desempate).

## Partners

Ninguno está confirmado. Son candidatos, con lo que les pedimos y lo que les damos.

### Sponsors de Dev3pack

| Sponsor | Uso real en AuthDiff | Decisión |
| --- | --- | --- |
| Solana | Todo el producto | Track principal: Best App Overall |
| Supabase | Organizaciones, políticas versionadas, trabajos, informes, RLS por organización y cola (Supabase Queues) | Usar y mostrarlo en la demo técnica |
| Solana Mobile | Vista de firma para Seeker | Fuera, salvo que el equipo crezca |
| ElevenLabs, Firecrawl | No resuelven nada del núcleo | No forzarlos |

### Ecosistema (validación y distribución)

| Candidato | Por qué | Qué les pedimos |
| --- | --- | --- |
| Equipos que operan multisigs de Squads | Son el comprador: CTO o responsable de seguridad | 20 minutos: cómo revisan hoy un cambio de configuración, cuánto tardan, qué los preocupa |
| Squads | AuthDiff se apoya en su programa v4 | Feedback técnico y, si encaja, mención en su ecosistema |
| Superteam Perú y la build station de Lima | Mentores, contactos con protocolos, visibilidad local | Revisión del pitch y presentaciones a equipos |
| Auditoras (OtterSec, Sec3, Ackee, Neodyme) | Ven comprobaciones repetidas entre clientes | Qué comprobaciones repiten tras cada cambio de autoridad |
| Helius (Watchtower) y Solana Foundation (Microscope) | Alertan cuando algo ya cambió; AuthDiff actúa antes de firmar | Posicionarnos como complemento, no como competencia |

### Lo que no decimos

- No llamamos partner a nadie que no haya aceptado por escrito.
- No usamos logos de terceros sin permiso.
- No atribuimos a Drift una configuración que no esté respaldada con transacciones y fuentes. El escenario se presenta como de demostración.

## Diferenciación (por validar con compradores)

Ya existen herramientas que muestran propuestas legibles (Asymmetric Multisig Verifier) y que auditan la configuración contra una política (Squads Treasury Skill). Mostrar una propuesta o revisar umbral y timelock no basta.

AuthDiff permite comprobar, antes de ejecutar un cambio administrativo, si los controles siguen funcionando: quién puede hacer qué, por qué ruta y bajo qué condiciones. Cada conclusión trae evidencia reproducible. Y el programa on-chain hace cumplir la parte determinista de la política, en lugar de solo informar.
