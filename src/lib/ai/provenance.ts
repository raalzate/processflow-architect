// =============================================================================
// Procedencia de la IA — describe, para la UI, QUÉ motor atenderá una petición.
//
// El arquitecto debe poder confiar en el origen antes de firmar una decisión:
// ¿salió del modelo LOCAL (offline, en su equipo) o de la NUBE (su proveedor)?
// Este módulo es lógica PURA (sin React): traduce los ajustes + estado de llaves
// a una etiqueta honesta, incluida la degradación a local cuando falta la llave.
// =============================================================================

import { motorDelAnalista } from "./agent-engine";
import {
  type AiRemoteSettings,
  type KeyStatus,
  harnessOf,
  providerInfo,
} from "./remote-settings";
import { CLI_INFO } from "@/lib/agent-cli/types";
import { puedeUsarIaLocal, type EstadoIaLocal } from "./local-capability";

export interface EngineDescription {
  /**
   * ¿Hay ALGÚN motor que pueda atender la petición? `false` cuando el equipo no
   * puede con la IA local (sin WebGPU) y tampoco hay nube configurada: la UI
   * deshabilita lo que dependa de IA en vez de dejar que falle al pulsarlo (#202).
   */
  available: boolean;
  /** true si la petición se resolverá (al menos en parte) en el equipo local. */
  isLocal: boolean;
  /** Etiqueta corta para un badge. */
  label: string;
  /** Detalle para el tooltip (motor/proveedor o motivo del respaldo). */
  detail: string;
}

const LOCAL: EngineDescription = {
  available: true,
  isLocal: true,
  label: "IA local",
  detail: "LiteRT-LM · se ejecuta en tu equipo, sin conexión",
};

/** Lo que se sabe del motor local (ver `local-capability.ts`). */
export interface ContextoLocal {
  estadoLocal: EstadoIaLocal;
  /** ¿El CLI del modo `cli` está instalado? Omitido = se asume que sí (feature 021). */
  cliDisponible?: boolean;
}

/** No hay motor: ni local (el equipo no puede) ni nube (no hay llave). */
const sinIa = (motivo: string): EngineDescription => ({
  available: false,
  isLocal: false,
  label: "Sin IA",
  detail: motivo,
});

/**
 * Describe el motor efectivo según el modo elegido y, si se conoce, el estado
 * de las llaves. Sin llave para el proveedor, los modos remoto/híbrido caen a
 * local (igual que el router): la etiqueta lo dice en vez de mentir "nube".
 *
 * @param settings Ajustes de IA remota (modo/proveedor).
 * @param keys     Estado de llaves por proveedor (opcional; viene del main).
 *                 Si se omite, se asume configurado (mejor esfuerzo).
 */
export function describeEngine(
  settings: AiRemoteSettings,
  keys?: KeyStatus,
  /**
   * Estado del motor local. Omitido = se asume que sirve (es lo que valía antes
   * de que existiera la detección, y lo que quieren las pruebas viejas).
   */
  ctx?: ContextoLocal
): EngineDescription {
  // Un equipo sin WebGPU no tiene motor local: decir "IA local" ahí sería
  // prometer algo que va a fallar al pulsarlo.
  const hayLocal = ctx ? puedeUsarIaLocal(ctx.estadoLocal) : true;
  const motivoSinLocal =
    ctx?.estadoLocal === "sin-webgpu"
      ? "Este equipo no expone WebGPU, que es lo que necesita el motor local (LiteRT-LM)."
      : "El motor local sólo corre dentro de la aplicación de escritorio.";

  if (settings.mode === "local") {
    return hayLocal ? LOCAL : sinIa(`${motivoSinLocal} Activá un proveedor de nube en Ajustes si querés sugerencias.`);
  }

  // Modo CLI (feature 021): razona el arnés del usuario (Claude Code, Codex o
  // Antigravity), actúa la app.
  // No es "local" (el texto sale de Anthropic por la sesión del CLI) ni "nube
  // con llave de la app": es su propia procedencia, y el badge la nombra.
  if (settings.mode === "cli") {
    const arnes = CLI_INFO[harnessOf(settings)].label;
    const hayCli = ctx?.cliDisponible ?? true;
    if (hayCli) {
      return {
        available: true,
        isLocal: false,
        label: arnes,
        detail: `Razona tu ${arnes} (con tu sesión, sin llave en la app); las acciones las hace la app`,
      };
    }
    if (!hayLocal) return sinIa(`${arnes} no está instalado y no hay motor local. ${motivoSinLocal}`);
    return {
      available: true,
      isLocal: true,
      label: "IA local (respaldo)",
      detail: `${arnes} no está instalado en este equipo: se usa la IA local`,
    };
  }

  const info = providerInfo(settings.provider);
  // Sólo se puede afirmar "nube" si sabemos que hay llave (o no nos dieron el
  // estado y confiamos en la configuración).
  const hasKey = keys ? !!keys[settings.provider] : true;

  if (!hasKey) {
    // Sin llave el router cae a local… salvo que este equipo tampoco pueda: ahí
    // no hay respaldo que ofrecer, y decirlo es más útil que inventarlo.
    if (!hayLocal) return sinIa(`Sin llave para ${info.label} y sin motor local. ${motivoSinLocal}`);
    return {
      available: true,
      isLocal: true,
      label: "IA local (respaldo)",
      detail: `Sin llave para ${info.label}: se usa la IA local`,
    };
  }

  if (settings.mode === "hybrid") {
    // Sin motor local el híbrido es remoto entero: lo ligero también sube.
    if (!hayLocal) {
      return {
        available: true,
        isLocal: false,
        label: "IA en la nube",
        detail: `Todo en ${info.label}: este equipo no tiene motor local`,
      };
    }
    return {
      available: true,
      isLocal: true, // lo ligero sigue corriendo local
      label: "IA híbrida",
      detail: `Ligero en local · complejo en ${info.label}`,
    };
  }

  // mode === "remote"
  return {
    available: true,
    isLocal: false,
    label: "IA en la nube",
    detail: info.label,
  };
}

/**
 * Motor del CHAT DEL AGENTE. No pasa por el router: `runLitertAgent` corre en el
 * renderer sobre LiteRT sí o sí, así que el badge del panel no puede decir
 * «nube» por tener una llave configurada — eso hacía creer que un pedido fallido
 * lo había atendido el proveedor remoto (#358). Los ajustes entran sólo para
 * mantener la firma del badge; lo único que decide es si el equipo tiene motor.
 *
 * Feature 021: el CONSTRUCTOR pasa por el router (`deps.generate → route`).
 * Feature 030: el ANALISTA también, pero sólo en modo `cli` con el arnés
 * disponible (`motorDelAnalista`); en los demás modos sigue en el motor local,
 * y eso es lo que dice el badge.
 */
export function describeAgentEngine(
  settings: AiRemoteSettings,
  _keys?: KeyStatus,
  ctx?: ContextoLocal
): EngineDescription {
  // Feature 030: en modo «Arnés» el analista razona en el CLI del usuario, igual
  // que el resto de la app. Sin CLI sigue abajo, con el local de respaldo.
  if (settings.mode === "cli" && motorDelAnalista(settings.mode, { cli: ctx?.cliDisponible ?? true }) === "cli") {
    const arnes = CLI_INFO[harnessOf(settings)].label;
    return {
      available: true,
      isLocal: false,
      label: arnes,
      detail: `El agente del chat razona en tu ${arnes} (con tu sesión, sin llave en la app); los artefactos los arma la app`,
    };
  }
  const hayLocal = ctx ? puedeUsarIaLocal(ctx.estadoLocal) : true;
  if (!hayLocal) {
    return sinIa(
      ctx?.estadoLocal === "sin-webgpu"
        ? "Este equipo no expone WebGPU: el agente necesita el motor local (LiteRT-LM)."
        : "El agente sólo corre dentro de la aplicación de escritorio."
    );
  }
  return {
    available: true,
    isLocal: true,
    label: "IA local",
    detail: "El agente del chat razona en tu equipo (LiteRT-LM), aunque tengas un proveedor de nube configurado",
  };
}
