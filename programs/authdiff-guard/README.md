# authdiff-guard (propuesta, sin código todavía)

Programa Rust propio de AuthDiff. Su función: **hacer cumplir on-chain la parte determinista de la política** sobre los cambios de configuración de un multisig de Squads v4. No registra hashes de informes: eso no verifica su contenido.

## Por qué hace falta on-chain

La verificación off-chain informa; un firmante puede ignorarla. Si el multisig es *controlado* y su `config_authority` es un PDA de este programa, los cambios de miembros, umbral, timelock y límites de gasto solo pueden pasar por el guard. El guard rechaza en la cadena un cambio como "umbral 2 y demora de 0 segundos", aunque los firmantes lo aprueben.

Squads documenta que, cuando `config_authority` está fijada, todos los cambios de configuración deben estar firmados por ella ([referencia de cuentas](https://docs.squads.so/main/development/reference/accounts)).

## Diseño propuesto

- `Policy` (PDA por multisig): umbral mínimo, rango de timelock, destinos aprobados y monto máximo por mint para límites de gasto. Versión y autoridad de la política.
- `PendingChange` (PDA): acciones propuestas y aprobaciones de miembros.
- `propose_change(actions)`: lo crea un miembro del multisig.
- `approve_change()`: firma de miembros; el umbral se lee de la cuenta del multisig.
- `execute_change()`: comprueba la política con el estado resultante y, si cumple, llama por CPI a la instrucción de Squads correspondiente firmando con el PDA.

Primer alcance: `ChangeThreshold`, `SetTimeLock`, `AddSpendingLimit`.

## Hipótesis que hay que comprobar en el Sprint 0

1. Las instrucciones de multisig controlado de Squads v4 aceptan como `config_authority` un PDA que firma por CPI.
2. El crate `squads-multisig` permite construir esas CPI con versiones compatibles de Anchor.
3. El costo de mantener las aprobaciones en el guard no duplica de forma inaceptable la experiencia de Squads.

Si (1) falla, la alternativa es que el guard sea un miembro votante que solo aprueba cambios que cumplen la política. Es más débil: no puede impedir que los demás miembros alcancen el umbral sin él.

## Riesgos

- Squads desaconseja los multisigs controlados para la mayoría de los casos: la `config_authority` cambia la configuración sin consenso ([Controlled Multisigs](https://docs.squads.so/main/development/reference/controlled-multisigs)). El guard solo tiene sentido si exige consenso y política a la vez; así hay que explicarlo.
- Squads tiene un programa nuevo, Smart Account, con políticas programables. El guard apunta a Squads v4; Smart Account va al roadmap.

- El guard pasa a ser una pieza crítica: su autoridad de actualización debe ser el propio multisig o el programa debe quedar inmutable.
- Un bug en el guard puede bloquear cambios de configuración legítimos. Hace falta una ruta de recuperación documentada.
