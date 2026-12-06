/**
 * @fileOverview Con qué motor corre el analista del chat de la app. Feature 030, #791.
 *
 * Une la decisión (`motorDelAnalista`) con el transporte: en modo «Arnés» cada
 * turno del agente es una `analystTurnTask` que el router manda al CLI del
 * usuario. Sin arnés devuelve `undefined` y `runLitertAgent` usa el motor local.
 */

import { motorDelAnalista } from "./agent-engine";
import { motorPorGenerador, type AgentMotor, type Generador } from "./agent-motor";
import { cliAvailable } from "./providers";
import { modelFor, type AiRemoteSettings } from "./remote-settings";
import { route } from "./router";
import { analystTurnTask } from "./tasks";

/** Generación por el router en modo `cli`: si el CLI se cae, el router lo dice (`fellBack`). */
const porElRouter =
  (ajustes: AiRemoteSettings): Generador =>
  async (prompt, system) =>
    (
      await route(
        analystTurnTask,
        { prompt, system },
        { mode: "cli", provider: ajustes.provider, model: modelFor(ajustes, ajustes.provider) }
      )
    ).output;

export function motorAnalista(
  ajustes: AiRemoteSettings,
  deps: { cliDisponible?: () => boolean; generar?: Generador } = {}
): AgentMotor | undefined {
  const cli = (deps.cliDisponible ?? cliAvailable)();
  if (motorDelAnalista(ajustes.mode, { cli }) !== "cli") return undefined;
  return motorPorGenerador(deps.generar ?? porElRouter(ajustes));
}
