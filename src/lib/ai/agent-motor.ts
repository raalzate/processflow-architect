/**
 * @fileOverview Motor del analista del chat de la app (PURO). Feature 030, #791.
 *
 * `runLitertAgent` nació pegado a LiteRT: abría una conversación en el engine
 * local y generaba los artefactos con `litertGenerate`. Con el modo «Arnés»
 * elegido en Ajustes las sugerencias y el constructor ya corrían en el CLI del
 * usuario, pero el analista seguía local: el humano configuraba Codex y el chat
 * de la app le contestaba Gemma. Acá está la costura: el agente habla con un
 * `AgentMotor` y no sabe cuál es. El local sigue siendo una conversación viva
 * del engine (reusa el contexto ya procesado); cualquier otro generador de un
 * solo tiro —un CLI, la nube— se envuelve con `motorPorGenerador`, que guarda
 * la conversación y la reenvía entera en cada turno.
 */

import type { LitertConversation, LitertMessage } from "./litert-engine";

export interface AgentMotor {
  /** Un tiro: mensajes de sistema y usuario → texto. */
  generate(messages: LitertMessage[]): Promise<string>;
  /** Conversación con un system fijo, para el bucle del agente. */
  conversation(system: string): Promise<LitertConversation>;
}

/** Generador de un solo tiro: lo que ofrecen el router, un CLI o la nube. */
export type Generador = (prompt: string, system?: string) => Promise<string>;

/**
 * Turnos previos que se reenvían. El bucle del agente es corto (pensar →
 * herramienta → observar), pero una exploración larga no puede crecer sin techo:
 * se conservan el primer mensaje (el pedido) y los últimos.
 */
export const MAX_TURNOS_REENVIADOS = 12;

const unir = (messages: LitertMessage[], role: LitertMessage["role"]): string =>
  messages
    .filter((m) => m.role === role)
    .map((m) => m.content)
    .join("\n\n");

/** Cómo se le cuenta a un generador sin memoria lo que ya se habló. */
export function transcripcion(turnos: { user: string; assistant: string }[], siguiente: string): string {
  if (turnos.length === 0) return siguiente;
  const visibles =
    turnos.length > MAX_TURNOS_REENVIADOS ? [turnos[0], ...turnos.slice(-(MAX_TURNOS_REENVIADOS - 1))] : turnos;
  const previo = visibles.map((t) => `[Mensaje]\n${t.user}\n\n[Tu respuesta]\n${t.assistant}`).join("\n\n");
  return `Conversación hasta ahora:\n\n${previo}\n\n[Mensaje]\n${siguiente}\n\nRespondé SÓLO a este último mensaje, con el mismo formato que venís usando.`;
}

export function motorPorGenerador(generar: Generador): AgentMotor {
  return {
    generate: (messages) => generar(unir(messages, "user"), unir(messages, "system") || undefined),
    conversation: async (system) => {
      const turnos: { user: string; assistant: string }[] = [];
      let cerrada = false;
      return {
        send: async (userText, onToken) => {
          if (cerrada) throw new Error("La conversación ya se cerró.");
          const texto = await generar(transcripcion(turnos, userText), system);
          turnos.push({ user: userText, assistant: texto });
          // Un generador de un tiro no transmite: el texto llega entero, de una vez.
          onToken?.(texto);
          return texto;
        },
        close: async () => {
          cerrada = true;
        },
      };
    },
  };
}
