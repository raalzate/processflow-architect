

# Agent Rules <!-- tessl-managed -->

@.tessl/RULES.md follow the [instructions](.tessl/RULES.md)

# Guía del repo para cualquier arnés

Este archivo lo leen los arneses que no conocen `CLAUDE.md` (Codex, Antigravity, opencode…).
Las reglas del repo NO se duplican acá: **antes de tocar nada, leé completos**

1. [`CLAUDE.md`](CLAUDE.md) — el arnés, la arquitectura y las reglas de desarrollo. El nombre es
   histórico: vale para todo agente, no sólo para Claude Code.
2. [`CONSTITUTION.md`](CONSTITUTION.md) — los principios que no se negocian (los BLOCKING tienen
   un comando que falla si se violan).

Qué mecanismos te alcanzan según tu arnés está en
[`docs/harness/harness.md`](docs/harness/harness.md#otros-arneses). En corto: los hooks de git
(`npm run hooks:install`), `npm run gate` y CI valen para todos; los frenos en el momento de editar
corren en Claude Code y en Codex (`.codex/hooks.json`, generado desde `.claude/`).
