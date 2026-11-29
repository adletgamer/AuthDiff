# Checklist de entrega

## Listo

- [x] Repositorio público: https://github.com/adletgamer/AuthDiff (rama `main`).
- [x] Demo en vivo: https://authdiff.vercel.app. Se despliega en cada merge a `main`.
- [x] CI en verde en cada PR: typecheck, tests, `next build` y `cargo check` del guard.
- [x] Programa propio en Rust: `programs/authdiff-guard` (Anchor), probado en Surfpool, casos A–F.
- [x] Verificación contra devnet real (BiMq…ZVDH #1 y GyMy…BbWw #1).
- [x] Simulación en fork bajo demanda (Vercel Sandbox + Surfpool), probada en vivo.
- [x] Rechazo firmado con Wallet Standard (devnet). El endpoint está probado en vivo con 5 casos.
- [x] Servidor MCP en `/api/mcp`, probado en vivo con simulación.
- [x] README con resumen en inglés, límites conocidos y corte previo al evento (`fdcf9b9`).
- [x] Guion de demo: [DEMO.md](DEMO.md).
- [x] Página `/guard`: consulta en vivo si el programa está en devnet y muestra los casos A–F.
- [x] Prueba de humo de producción en GitHub Actions tras cada despliegue (`scripts/smoke.sh`, 16 casos).

## Lo hace el equipo

- [ ] Grabar el video de demo (3 min) siguiendo [DEMO.md](DEMO.md) y el video técnico.
- [ ] Probar "Firmar un rechazo" con la wallet de un miembro real de devnet.
- [ ] Enviar en la plataforma de la hackathon: repo, demo, videos y la descripción en inglés del README.

## Opcional, si hay tiempo

- [ ] Desplegar `authdiff-guard` en devnet. Hacen falta unos 3 SOL de devnet en el pagador `CSTnHmaS78bvv7KcMgUBvWoqSMTPvAqXuSv7u95cxyUU`. Luego basta con un comando: `scripts/deploy-guard-devnet.sh` en el sandbox con las llaves. Ese comando despliega, corre los casos A–F en devnet y deja `guard-devnet.json` listo para pegar en `apps/web/lib/guard-results.ts`.
- [ ] Conectar Supabase al proyecto de Vercel para que producción guarde informes y `get_report` funcione.
- [ ] Rate limit en `/verificar?sim=1` y `/api/mcp` (Vercel Firewall) si la demo se comparte en público: cada simulación arranca un sandbox.

## Fuera de alcance

- x402 (cobro por consulta): opcional, no agrega verificación.
- Transacciones de bóveda hacia programas externos.
- Rechazo firmado en mainnet.
