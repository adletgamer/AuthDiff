# Guion de demo (3 minutos)

Todo en vivo sobre https://authdiff.vercel.app, contra devnet real. Antes de grabar, abre las dos verificaciones una vez para que el RPC responda rápido.

## 0:00 – 0:20 · El problema

"Un cambio de configuración en un multisig parece inofensivo: bajar un umbral, ajustar una demora, añadir un límite de gasto para un agente. Pero quien firma no ve qué podrá hacer cada autoridad *después*. AuthDiff se lo muestra antes de firmar, con evidencia."

## 0:20 – 1:10 · Verificar una propuesta real

1. Abre `/verificar?cluster=devnet&multisig=GyMyA4cXMDnLvwv88vXhvF76uCbm5ewd7u3V7f56BbWw&tx=1`.
2. Señala la etiqueta "Leído de devnet en el slot …": no es una maqueta.
3. El veredicto **Incumple la política** muestra las 3 reglas incumplidas.
4. La tabla "Quién podrá hacer qué": una sola llave puede mover 1.000 SOL cada día **a cualquier destino, sin propuesta**.
5. "Cobertura y límites": el sha256 de cada cuenta leída y lo que este informe no cubre.

## 1:10 – 2:00 · Probarlo con operaciones reales

1. Pulsa **Simular en un fork**. Mientras corre: "Ejecutamos la propuesta real en un fork de devnet. Los miembros se sustituyen por llaves de prueba con los mismos permisos."
2. Cuando termina, abre la evidencia de "Gastar sin propuesta":
   - *Se ejecutó*: un miembro movió fondos a una dirección recién creada, sin propuesta.
   - *Rechazada por Squads: SpendingLimitExceeded*: el tope existe, pero el destino es libre.
3. "Cada rechazo lleva el error de Squads que lo produjo. Si no hay causa identificada, no cuenta como evidencia."

## 2:00 – 2:30 · Actuar

1. Abre `/verificar?cluster=devnet&multisig=BiMq8cEfYuEHVuoeiAGbyxgbGHCBhJeCYUwtdyVoZVDH&tx=1`. Es una propuesta **activa** que baja el umbral a 1.
2. **Firmar un rechazo en Squads**: la wallet del miembro vota en contra, con un memo que cita el informe. Es distinto de "Descartar esta revisión", que solo cierra la vista.
3. Para el rechazo hace falta la wallet de un miembro de ese multisig. Si no la tienes, muestra el botón y explica la comprobación previa: el servidor verifica que la propuesta esté activa y que la wallet vote antes de pedir la firma.

## 2:30 – 2:50 · Agentes y on-chain

1. `/agentes`: la misma verificación por MCP (`verify_proposal`, con `simulate: true`). "El agente recibe el mismo informe que tú; el veredicto lo decide un motor determinista, no un modelo."
2. `authdiff-guard`: un programa Anchor que, como `config_authority`, solo deja pasar los cambios de umbral y de demora que cumplen la política. Muestra la tabla de casos A–F de `docs/SPIKES.md`.

## 2:50 – 3:00 · Cierre

"AuthDiff: antes de firmar, mira qué podrá hacer cada autoridad después."
