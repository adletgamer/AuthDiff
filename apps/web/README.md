# apps/web

Next.js 16 en Vercel: páginas, API v1 y re-evaluación de informes.

- `POST /api/v1/verifications` lee la propuesta de la red, evalúa la política y guarda el informe. Si
  `AUTHDIFF_SIMULATION=1`, encola además una simulación y responde `status: "simulating"`.
- `GET /api/v1/verifications/{id}/report` devuelve `{ status, report }`. Cuando el worker termina, re-evalúa
  la entrada guardada con la evidencia simulada (una sola vez) y devuelve el informe final.
- La web nunca ejecuta Surfpool: eso vive en `apps/worker`, un proceso persistente fuera de Vercel.
