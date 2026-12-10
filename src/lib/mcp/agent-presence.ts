/**
 * @fileOverview Presencia del AGENTE que edita por MCP (PURO). Feature 029, #780.
 *
 * Un colaborador humano se ve en el lienzo: cursor, nombre y lo que tiene
 * seleccionado. Un agente externo no: las cajas cambiaban sin autor y el humano
 * tenía que leer el chat para saber qué pasó y dónde. Acá se decide qué mostrar
 * por cada edición —a qué caja va el cursor, qué se resalta, qué dice la
 * etiqueta—; el lienzo lo dibuja con la MISMA capa que a las personas
 * (`PresenceLayer`) y la sala lo reparte como una sesión más.
 */

import type { GraphData } from "../types";
import type { ViewEdit } from "./view-edit";
import { plano } from "./tipo-notacion";

/** Sin actividad, el cursor del agente se va solo: un cursor quieto para siempre miente. */
export const AGENT_TTL_MS = 15_000;
const MAX_NOMBRE = 24;
const MAX_NOTA = 80;
const MAX_ETIQUETA = 64;
/** Caja por defecto de `PresenceLayer` cuando el elemento no guarda tamaño. */
const ANCHO = 180;
const ALTO = 80;

/** Lo que el agente aporta a una presencia; vista, sesión y nombre los pone la app. */
export interface AgentTarget {
  /** Punto del lienzo: respaldo para quien no conoce `anchorId` (clientes viejos). */
  pointer: { x: number; y: number } | null;
  selectedIds: string[];
  /** Caja a la que se ancla el cursor: sigue al elemento aunque se mueva. */
  anchorId?: string;
  note?: string;
  /**
   * Cajas que el agente lleva en la mano, donde están ahora: el lienzo las pinta
   * ahí mientras las arrastra, como al colaborador humano que arrastra.
   */
  moving?: { id: string; x: number; y: number; width: number; height: number }[];
}

const limpiar = (s: string, max: number) =>
  s
    .replace(/[\u0000-\u001f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * Cómo se llama el agente. La cabecera `x-processflow-agent` la pone el servidor
 * directo con el `clientInfo.name` del cliente; por HTTP puro sólo hay
 * `User-Agent`, y `node`/`undici` no nombran a nadie.
 */
export function nombreDeAgente(origen: { agente?: string | null; userAgent?: string | null }): string {
  const propio = limpiar(origen.agente ?? "", MAX_NOMBRE);
  if (propio) return propio;
  const producto = limpiar((origen.userAgent ?? "").split(/[\/\s]/)[0] ?? "", MAX_NOMBRE);
  return producto && !/^(node|undici|mozilla|fetch)$/i.test(producto) ? producto : "Agente";
}

/** Sesión del agente dentro de la del humano: el motor la trata como otro cursor. */
export function agentSessionId(sessionId: string): string {
  return `agent-${sessionId.replace(/[^a-zA-Z0-9-]/g, "")}`.slice(0, 64);
}

export function agentLabel(nombre: string, nota?: string): string {
  const n = limpiar(nota ?? "", MAX_NOTA);
  return (n ? `${nombre} · ${n}` : nombre).slice(0, MAX_ETIQUETA);
}

interface Caja {
  id?: string;
  nombre: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

/** Nodos y contenedores con su geometría, como los nombra el humano. */
function cajas(g: GraphData): Caja[] {
  const nodos = [
    ...(g.big_picture?.nodos ?? []),
    ...(g.agregados ?? []).flatMap((a) => a.nodos ?? []),
  ].map((n) => ({ id: n.id, nombre: n.nombre, x: n.x, y: n.y, width: n.width, height: n.height }));
  const contenedores = (g.agregados ?? []).map((a) => ({
    id: a.id,
    nombre: a.nombre_agregado,
    x: a.x,
    y: a.y,
    width: a.width,
    height: a.height,
  }));
  return [...nodos, ...contenedores];
}

const buscar = (g: GraphData, nombre: string): Caja[] =>
  cajas(g).filter((c) => plano(c.nombre ?? "") === plano(nombre));

const centro = (c: Caja | undefined): { x: number; y: number } | null =>
  c && Number.isFinite(c.x) && Number.isFinite(c.y)
    ? { x: c.x! + (c.width ?? ANCHO) / 2, y: c.y! + (c.height ?? ALTO) / 2 }
    : null;

const sobre = (c: Caja | undefined, note: string): AgentTarget => ({
  pointer: centro(c),
  selectedIds: c?.id ? [c.id] : [],
  ...(c?.id ? { anchorId: c.id } : {}),
  note,
});

/**
 * Qué muestra el cursor después de aplicar `edit`. Se mira el grafo RESULTANTE
 * (la caja nueva ya tiene lugar); lo que se quitó sólo existe en el anterior.
 */
export function presenciaDeEdicion(antes: GraphData, despues: GraphData, edit: ViewEdit): AgentTarget {
  switch (edit.kind) {
    case "add-element":
      return sobre(buscar(despues, edit.name)[0], `agregó «${edit.name}»`);
    case "update-element": {
      const nombre = edit.newName?.trim() || edit.name;
      return sobre(buscar(despues, nombre)[0], `cambió «${nombre}»`);
    }
    case "set-spec":
      return sobre(buscar(despues, edit.name)[0], `escribió la spec de «${edit.name}»`);
    case "remove-element":
      return { pointer: centro(buscar(antes, edit.name)[0]), selectedIds: [], note: `quitó «${edit.name}»` };
    case "add-edge":
    case "update-edge":
    case "remove-edge": {
      const origen = buscar(despues, edit.from)[0];
      const destino = buscar(despues, edit.to)[0];
      const verbo = edit.kind === "add-edge" ? "conectó" : edit.kind === "update-edge" ? "cambió" : "desconectó";
      return {
        pointer: centro(destino) ?? centro(origen),
        selectedIds: [origen?.id, destino?.id].filter((id): id is string => Boolean(id)),
        ...(destino?.id ? { anchorId: destino.id } : {}),
        note: `${verbo} «${edit.from}» → «${edit.to}»`,
      };
    }
    default:
      return { pointer: null, selectedIds: [], note: "reemplazó la vista" };
  }
}

/** `point_at`: señalar por nombre. Con homónimos o sin coincidencia no elige. */
export function planPointAt(
  g: GraphData,
  elemento?: string,
  nota?: string
): { ok: true; presence: AgentTarget } | { ok: false; error: string } {
  const note = limpiar(nota ?? "", MAX_NOTA) || undefined;
  const nombre = elemento?.trim();
  if (!nombre) return { ok: true, presence: { pointer: null, selectedIds: [], ...(note ? { note } : {}) } };
  const hallados = buscar(g, nombre);
  if (hallados.length === 1) {
    const { note: _n, ...base } = sobre(hallados[0], "");
    return { ok: true, presence: { ...base, ...(note ? { note } : {}) } };
  }
  if (hallados.length > 1) {
    return {
      ok: false,
      error: `Hay ${hallados.length} elementos llamados «${nombre}» en la vista: renombrá uno para poder señalarlo.`,
    };
  }
  const opciones = cajas(g)
    .slice(0, 30)
    .map((c) => `«${c.nombre}»`)
    .join(", ");
  return { ok: false, error: `No hay un elemento «${nombre}» en la vista. Los que hay: ${opciones || "(ninguno)"}.` };
}
