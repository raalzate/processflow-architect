/**
 * @fileOverview Quita las franjas vacías del lienzo (PURO). #841.
 *
 * Las disposiciones globales reparten las cajas en una grilla pensada para el
 * caso general, y los movimientos locales llevan una caja «junto a» otra sin
 * devolver el lugar que dejó: con un C4 real quedó un grupo como franja enorme
 * y casi vacía y líneas que cruzaban medio lienzo. Una persona ahí junta todo.
 *
 * Compactar trabaja por eje: marca la franja que ocupa cada caja (con medio
 * pasillo de cada lado) y los bordes y el título de cada grupo; lo que no está
 * marcado por nadie es vacío y se quita. Como la transformación es monótona en
 * cada eje, el orden se conserva: nada se encima que no estuviera encimado,
 * cada caja sigue dentro de su grupo y los grupos que cruzaban un vacío se
 * achican. Entre dos cosas queda siempre un pasillo.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import { isContainerType } from "../../mcp/catalog";

/** Lo que queda entre dos cosas vecinas tras compactar. */
export const PASILLO = 60;
const MEDIO = PASILLO / 2;
/** Alto del rótulo de un grupo: la primera fila va debajo. */
const TITULO_ALTO = 28;
/** Ancho del rótulo: un grupo no se achica por debajo de su título. */
const TITULO_ANCHO = 320;

type Tramo = [number, number];

/** f(v): cuánto se corre una coordenada al quitar los vacíos de su eje. */
function corrimiento(ocupado: Tramo[]): (v: number) => number {
  const ts = [...ocupado].sort((a, b) => a[0] - b[0]);
  // Los vacíos: [desde, hasta) entre tramos ocupados que no se tocan.
  const vacios: Tramo[] = [];
  let fin = -Infinity;
  for (const [a, b] of ts) {
    if (fin > -Infinity && a > fin) vacios.push([fin, a]);
    fin = Math.max(fin, b);
  }
  return (v) => {
    let d = 0;
    for (const [a, b] of vacios) {
      if (v >= b) d += b - a;
      else if (v > a) d += v - a;
    }
    return Math.round(v - d);
  };
}

export function compactar(m: DiagramModel): DiagramModel {
  const ubicados = m.nodes.filter((n) => typeof n.x === "number" && typeof n.y === "number");
  if (ubicados.length < 2) return m;
  const enX: Tramo[] = [], enY: Tramo[] = [];
  for (const n of ubicados) {
    const x = n.x!, y = n.y!, w = n.width ?? 0, h = n.height ?? 0;
    if (isContainerType(n.tipo_elemento)) {
      enX.push([x - MEDIO, x + Math.min(w, TITULO_ANCHO) + MEDIO], [x + w - MEDIO, x + w + MEDIO]);
      enY.push([y - MEDIO, y + TITULO_ALTO + MEDIO], [y + h - MEDIO, y + h + MEDIO]);
    } else {
      enX.push([x - MEDIO, x + w + MEDIO]);
      enY.push([y - MEDIO, y + h + MEDIO]);
    }
  }
  const fx = corrimiento(enX), fy = corrimiento(enY);
  const nodes = m.nodes.map((n) => {
    if (typeof n.x !== "number" || typeof n.y !== "number") return n;
    if (!isContainerType(n.tipo_elemento)) return { ...n, x: fx(n.x), y: fy(n.y) };
    const x = fx(n.x), y = fy(n.y);
    return { ...n, x, y, width: fx(n.x + (n.width ?? 0)) - x, height: fy(n.y + (n.height ?? 0)) - y };
  });
  const punto = (p: { x: number; y: number }) => ({ ...p, x: fx(p.x), y: fy(p.y) });
  const edges = m.edges.map((e) => {
    const r = e as typeof e & { midpoint?: { x: number; y: number } };
    if (!e.midpoints?.length && !r.midpoint) return e;
    return {
      ...e,
      ...(e.midpoints?.length ? { midpoints: e.midpoints.map(punto) } : {}),
      ...(r.midpoint ? { midpoint: punto(r.midpoint) } : {}),
    };
  });
  return { ...m, nodes, edges };
}
