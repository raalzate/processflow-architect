---
name: gate
description: Corre el gate del repo (self-test · linkcheck · lint · typecheck · tests · build) e interpreta el resultado.
---

<!-- GENERADO por scripts/harness-project.mjs — no editar: la fuente es .claude/ (npm run harness:project). -->

Modo pedido: `(lo que el humano haya escrito al invocar este skill)` (vacío = completo; `fast` = sin build, señal de desarrollo).

1. Delegá la corrida al subagente `gate-runner` para que el log no entre a este contexto.
2. Si el veredicto es VERDE: decilo con las señales que corrieron. `fast` verde **no es entregable**.
3. Si es ROJO:
   - leé el error real (archivo, línea, mensaje) antes de tocar nada;
   - arreglá **la causa**, jamás la aserción;
   - volvé a correr el gate.
4. Presupuesto: 2 intentos sobre el mismo error. Al tercero parás y escalás con el diagnóstico
   (qué probaste, qué descartaste, qué falta saber).

Nunca reportes "listo" sin gate completo verde.
