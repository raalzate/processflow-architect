/**
 * @fileOverview «Mejorá los óvalos», «ordená el lienzo» (PURO). #815.
 *
 * Es un pedido de GEOMETRÍA: el modelo no lo puede resolver —refinar devuelve
 * estructura y la fusión conserva la posición vieja de cada caja—, así que lo
 * resuelve esto, sin inferencia:
 *
 *  1. cada contenedor se ajusta a sus cajas; el que se dibuja como elipse se
 *     dimensiona para que las ESQUINAS de sus cajas caigan dentro del óvalo;
 *  2. los contenedores encimados se separan (el de abajo baja con su contenido);
 *  3. las cajas encimadas o afuera se reubican en un hueco (reparación local).
 *
 * Lo que no estorba no se mueve: no es «Organizar», que rehace todo el lienzo.
 */
import type { GraphData } from "../../types";
import { isBlobContainer, type NotationId } from "../../notations";
import { fromGraphData, type DiagramModel } from "../../mcp/diagram-builder";
import { isContainerType } from "../../mcp/catalog";
import { interseccion } from "./geometria";
import { problemas } from "./percepcion";
import { repararLocal } from "./reparar";
import { aplicarGeometria, conTamanos } from "./ordenar";

const MARGEN = 28;
/** Franja del nombre: arriba en un contenedor recto, abajo en un óvalo. */
const ROTULO_RECTO = 44;
const ROTULO_OVALO = 26;
const SEPARACION = 32;
/** Aire entre la esquina de una caja y el borde del óvalo que la contiene. */
const AIRE_ESQUINA = 22;

export interface Organizacion {
  graph: GraphData;
  /** Ids (del modelo) de lo que cambió de lugar o tamaño. */
  movidas: string[];
}

type Nodo = DiagramModel["nodes"][number];
const pos = (n: Nodo) => typeof n.x === "number" && typeof n.y === "number";

/** El contenedor justo alrededor de sus cajas. */
function ajustar(m: DiagramModel): DiagramModel {
  const nodes = m.nodes.map((n) => ({ ...n }));
  for (const madre of nodes.filter((n) => isContainerType(n.tipo_elemento))) {
    const hijas = nodes.filter((n) => n.container === madre.nombre && pos(n) && n.width && n.height);
    if (!hijas.length) continue;
    const x0 = Math.min(...hijas.map((h) => h.x!)), y0 = Math.min(...hijas.map((h) => h.y!));
    const x1 = Math.max(...hijas.map((h) => h.x! + h.width!)), y1 = Math.max(...hijas.map((h) => h.y! + h.height!));
    const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (isBlobContainer(madre.tipo_elemento)) {
      // Elipse que pasa por las esquinas del contenido: semiejes a = k·w/2 y
      // b = (h/2)/√(1−1/k²). k=√2 es la de menor área; con contenido muy
      // apaisado se achica k para no tener un óvalo el doble de ancho que lo que guarda.
      // El contenido se infla ANTES de inscribirlo: sumar margen a los semiejes
      // deja aire arriba y a los costados, pero en las esquinas la elipse sigue
      // rozando la caja (y la caja se lee cortada por el borde punteado).
      const wi = w + 2 * AIRE_ESQUINA, hi = h + 2 * AIRE_ESQUINA;
      const k = wi / Math.max(hi, 1) > 3 ? 1.12 : Math.SQRT2;
      const a = (k * wi) / 2 + MARGEN / 2;
      const b = hi / 2 / Math.sqrt(1 - 1 / (k * k)) + MARGEN / 2;
      Object.assign(madre, { x: Math.round(cx - a), y: Math.round(cy - b), width: Math.round(2 * a), height: Math.round(2 * b + ROTULO_OVALO) });
    } else {
      Object.assign(madre, {
        x: Math.round(x0 - MARGEN),
        y: Math.round(y0 - MARGEN - ROTULO_RECTO),
        width: Math.round(w + 2 * MARGEN),
        height: Math.round(h + 2 * MARGEN + ROTULO_RECTO),
      });
    }
  }
  return { ...m, nodes };
}

/** Contenedores de primer nivel sin encimarse: de arriba abajo, el que choca baja con su contenido. */
function separar(m: DiagramModel): DiagramModel {
  const nodes = m.nodes.map((n) => ({ ...n }));
  const raiz = nodes
    .filter((n) => isContainerType(n.tipo_elemento) && !n.container && pos(n) && n.width && n.height)
    .sort((a, b) => a.y! - b.y! || a.x! - b.x!);
  const caja = (n: Nodo) => ({ id: n.id, x: n.x!, y: n.y!, width: n.width!, height: n.height! });
  const bajar = (madre: Nodo, dy: number) => {
    madre.y! += dy;
    // Baja todo lo que vive adentro, a cualquier profundidad.
    const nombres = new Set([madre.nombre]);
    for (let cambio = true; cambio; ) {
      cambio = false;
      for (const n of nodes)
        if (n.container && nombres.has(n.container) && !nombres.has(n.nombre) && isContainerType(n.tipo_elemento)) {
          nombres.add(n.nombre);
          cambio = true;
        }
    }
    for (const n of nodes) if (n !== madre && n.container && nombres.has(n.container) && pos(n)) n.y! += dy;
  };
  for (let i = 1; i < raiz.length; i++)
    for (let j = 0; j < i; j++) {
      const [arriba, abajo] = [raiz[j], raiz[i]];
      if (interseccion(caja(arriba), caja(abajo), SEPARACION / 2) > 0) {
        const dy = arriba.y! + arriba.height! + SEPARACION - abajo.y!;
        if (dy > 0) bajar(abajo, dy);
      }
    }
  return { ...m, nodes };
}

export function organizarVista(graph: GraphData, notation: NotationId): Organizacion {
  const antes = conTamanos(fromGraphData(graph, notation), notation);
  let m = separar(ajustar(antes));
  const malas = problemas(m)
    .filter((p) => p.tipo === "cajas-encimadas" || p.tipo === "fuera-de-contenedor")
    .map((p) => p.ids[0]);
  if (malas.length) m = separar(ajustar(repararLocal(m, [...new Set(malas)]).model));

  const previo = new Map(antes.nodes.map((n) => [n.id, n]));
  const movidas = m.nodes
    .filter((n) => {
      const p = previo.get(n.id);
      return p && pos(n) && (Math.abs(n.x! - (p.x ?? n.x!)) > 1 || Math.abs(n.y! - (p.y ?? n.y!)) > 1 || n.width !== p.width || n.height !== p.height);
    })
    .map((n) => n.id);
  return { graph: movidas.length ? aplicarGeometria(graph, m, new Set(movidas)) : graph, movidas };
}
