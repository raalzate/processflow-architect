/**
 * @fileOverview Ordenar el lienzo después de una edición del AGENTE (PURO). #815.
 *
 * El agente agrega cajas sin posición (el lienzo las tira en la grilla por
 * índice del contenedor, encima de lo que hay) o reemplaza la vista con
 * posiciones calculadas sin mirar el lienzo (refinar). Acá se ubican SÓLO esas
 * cajas en un hueco junto a sus vecinas —lo que acomodó el humano no se mueve—
 * y se arma el recorrido del cursor para que el humano vea qué pasó y dónde.
 *
 * Medido sobre los diagramas reales de la feature 017 por qué local y no «Organizar»: en refinar el
 * global movía 53–68 % de las cajas del humano; el local, 0–2 %.
 */
import type { GraphData } from "../../types";
import type { NotationId } from "../../notations";
import { sizeOfType } from "../../notations";
import { fromGraphData, type DiagramModel } from "../../mcp/diagram-builder";
import { isContainerType } from "../../mcp/catalog";
import type { AgentTarget } from "../../mcp/agent-presence";
import { problemas } from "./percepcion";
import { repararLocal } from "./reparar";
import { recorridoDeCambios, recorridoDeConstruccion } from "./recorrido";

export interface OrdenDelAgente {
  graph: GraphData;
  /** Paradas del cursor, en orden. Vacío = nada que mostrar más allá de la edición. */
  paradas: AgentTarget[];
  /** Cajas que se ubicaron o movieron (ids del lienzo). */
  movidas: string[];
}

export interface OrdenOpts {
  /**
   * Cajas que el agente creó hace poco. Si una recibe una relación nueva, se la
   * acerca a su vecina: al crearla todavía no tenía con quién ir.
   */
  recientes?: ReadonlySet<string>;
}

const hoja = (n: { tipo_elemento: string }) => !isContainerType(n.tipo_elemento);
const tienePos = (n: { x?: number; y?: number }) => typeof n.x === "number" && typeof n.y === "number";

/** El modelo con el tamaño que el lienzo DIBUJA cada caja (no el de reserva de 160×90). */
export function conTamanos(m: DiagramModel, notation: NotationId): DiagramModel {
  return {
    ...m,
    nodes: m.nodes.map((n) => {
      if (!hoja(n) || (n.width && n.height)) return n;
      const s = sizeOfType(n.tipo_elemento, notation);
      return { ...n, width: n.width ?? s.w, height: n.height ?? s.h };
    }),
  };
}

export function ordenarTrasEdicion(
  antes: GraphData,
  despues: GraphData,
  notation: NotationId,
  opts: OrdenOpts = {}
): OrdenDelAgente {
  const sinCambio: OrdenDelAgente = { graph: despues, paradas: [], movidas: [] };
  const mA = conTamanos(fromGraphData(antes, notation), notation);
  let mD = conTamanos(fromGraphData(despues, notation), notation);
  const hojasD = mD.nodes.filter(hoja);
  // Un lienzo sin nada ubicado lo dispone el lienzo entero: no hay acomodo humano que cuidar.
  if (!hojasD.some(tienePos)) return sinCambio;

  const idsAntes = new Set(mA.nodes.map((n) => n.id));
  const porNombre = new Map(mD.nodes.map((n) => [n.nombre, n]));
  const vecinoUbicado = (id: string) => {
    for (const e of mD.edges) {
      const otro = e.fuente === id ? e.destino : e.destino === id ? e.fuente : undefined;
      const n = otro ? mD.nodes.find((x) => x.id === otro) : undefined;
      if (n && tienePos(n)) return n;
    }
    return undefined;
  };

  // 1. Las cajas sin posición reciben una provisoria (después se busca el hueco).
  const sinPos = new Set<string>();
  mD = {
    ...mD,
    nodes: mD.nodes.map((n) => {
      if (!hoja(n) || tienePos(n)) return n;
      const madre = n.container ? porNombre.get(n.container) : undefined;
      const v = vecinoUbicado(n.id);
      const p = madre && tienePos(madre) ? { x: madre.x! + 24, y: madre.y! + 60 } : v ? { x: v.x! + (v.width ?? 220) + 60, y: v.y! } : undefined;
      if (!p) return n;
      sinPos.add(n.id);
      return { ...n, ...p };
    }),
  };

  // 2. Qué mover: lo nuevo que estorba o se sale, lo que no tenía lugar y lo reciente que ganó vecina.
  const nuevas = new Set(mD.nodes.filter((n) => hoja(n) && !idsAntes.has(n.id)).map((n) => n.id));
  const aristasAntes = new Set(mA.edges.map((e) => `${e.fuente}|${e.destino}`));
  const conVecinaNueva = new Set(
    mD.edges
      .filter((e) => !aristasAntes.has(`${e.fuente}|${e.destino}`))
      .flatMap((e) => [e.fuente, e.destino])
      .filter((id) => opts.recientes?.has(id))
  );
  const estorban = problemas(mD, nuevas)
    .filter((p) => p.tipo === "cajas-encimadas" || p.tipo === "fuera-de-contenedor")
    .map((p) => p.ids[0])
    .filter((id) => nuevas.has(id) || sinPos.has(id) || opts.recientes?.has(id));
  const aMover = [...new Set([...sinPos, ...estorban, ...conVecinaNueva])];
  if (!aMover.length) return { ...sinCambio, paradas: paradasDe(mA, mD) };

  const rep = repararLocal(mD, aMover);
  const movidas = [...new Set([...rep.movidas, ...rep.empujadas])];
  return {
    graph: aplicarGeometria(despues, rep.model, new Set(movidas)),
    paradas: paradasDe(mA, rep.model),
    movidas,
  };
}

/** Una vista que estaba vacía se recorre como construcción; si no, por cambios (#824). */
function paradasDe(antes: DiagramModel, despues: DiagramModel): AgentTarget[] {
  const vacia = !antes.nodes.length;
  return vacia ? recorridoDeConstruccion(despues) : recorridoDeCambios(antes, despues).paradas;
}

/** El recorrido de construcción de una pestaña recién creada por el agente (#824). */
export function recorridoDeVistaNueva(graph: GraphData, notation: NotationId): AgentTarget[] {
  return recorridoDeConstruccion(conTamanos(fromGraphData(graph, notation), notation));
}

/**
 * Devuelve al grafo SÓLO la geometría de lo movido: el resto del GraphData
 * (specs, docs, estilos) no pasa por el modelo y no puede perder nada.
 */
export function aplicarGeometria(g: GraphData, m: DiagramModel, movidas: Set<string>): GraphData {
  const pos = new Map(m.nodes.filter((n) => movidas.has(n.id)).map((n) => [n.id, n]));
  const porNombre = new Map(m.nodes.filter((n) => movidas.has(n.id) && isContainerType(n.tipo_elemento)).map((n) => [n.nombre, n]));
  const nodo = <T extends { id: string }>(n: T): T => {
    const p = pos.get(n.id);
    return p ? { ...n, x: p.x, y: p.y, ...(p.width ? { width: p.width, height: p.height } : {}) } : n;
  };
  // El trazo calculado para la posición vieja ya no sirve: vuelve al enrutado de su notación.
  const arista = <T extends { fuente?: string; destino?: string }>(e: T): T => {
    if (!movidas.has(e.fuente ?? "") && !movidas.has(e.destino ?? "")) return e;
    const { midpoints: _m, midpoint: _p, geometriaAuto: _g, ...resto } = e as T & { midpoints?: unknown; midpoint?: unknown; geometriaAuto?: unknown };
    return resto as T;
  };
  return {
    ...g,
    big_picture: g.big_picture && {
      ...g.big_picture,
      nodos: (g.big_picture.nodos ?? []).map(nodo),
      aristas: (g.big_picture.aristas ?? []).map(arista),
    },
    agregados: (g.agregados ?? []).map((a) => {
      const c = porNombre.get(a.nombre_agregado);
      return {
        ...a,
        ...(c ? { x: c.x, y: c.y, width: c.width, height: c.height } : {}),
        nodos: (a.nodos ?? []).map(nodo),
        aristas: (a.aristas ?? []).map(arista),
      };
    }),
    politicas_inter_agregados: (g.politicas_inter_agregados ?? []).map(arista),
  };
}
