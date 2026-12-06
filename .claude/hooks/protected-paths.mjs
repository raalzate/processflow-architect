#!/usr/bin/env node
/**
 * PreToolUse Write|Edit|MultiEdit — rutas protegidas.
 *
 * Pilar 4: secretos, artefactos derivados e historia de git no los toca el agente.
 * La excepción legítima es que el humano haga el cambio él mismo.
 */
import { readInput, loadConfig, deny, allow, targetPaths, firstMatch } from "./harness.mjs";

const input = await readInput();
const config = loadConfig();
if (!config) allow();

// Fuera del repo no es asunto de este hook. Un parche (Codex) trae varias rutas:
// se frena en la primera protegida.
const candidatas = targetPaths(input).filter((r) => !r.startsWith(".."));
const rel = candidatas.find((r) => firstMatch(config.protectedPaths, r));
const hit = rel ? firstMatch(config.protectedPaths, rel) : null;
if (hit) {
  deny(
    `RUTA PROTEGIDA: \`${rel}\` no se edita desde el agente.\n` +
      `Motivo: ${hit.reason}\n` +
      `Si el cambio hace falta de verdad, pedíselo al humano y que lo haga él.`,
  );
}

allow();
