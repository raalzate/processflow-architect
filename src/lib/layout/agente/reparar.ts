/**
 * @fileOverview Reparación LOCAL del lienzo (PURO). #815.
 *
 * Mueve sólo las cajas señaladas a un hueco libre junto a sus vecinas y re-rutea
 * sólo sus relaciones. El resto —el mapa mental del humano— queda quieto: en
 * refinar, «Organizar» movía 53–68 % de las cajas previas; esto, 0–2 %.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import { idDeRelacion } from "../modelo";
import { costeLocal } from "../metrics";
import { rutarRelaciones } from "../routing";
import { blobs, cajas, centro, contiene, dentroDe, interseccion, relaciones, type Caja } from "./geometria";

const HOLGURA = 24; // separación mínima entre cajas
const PASO = 20;
const RADIO = 900;
const CABECERA = 44; // franja del título de un contenedor

/** Posiciones candidatas en anillos alrededor de `p`, de cerca a lejos. */
function* espiral(p: { x: number; y: number }) {
  yield p;
  for (let r = PASO; r <= RADIO; r += PASO)
    for (let dx = -r; dx <= r; dx += PASO)
      for (const dy of Math.abs(dx) === r ? range(-r, r) : [-r, r]) yield { x: p.x + dx, y: p.y + dy };
}
function range(a: number, b: number) {
  const out: number[] = [];
  for (let v = a; v <= b; v += PASO) out.push(v);
  return out;
}

export interface Reparacion {
  model: DiagramModel;
  movidas: string[];
  /** Contenedores que crecieron para dar lugar (y lo que empujaron). */
  empujadas: string[];
}

export function repararLocal(m0: DiagramModel, ids: string[]): Reparacion {
  let m: DiagramModel = { ...m0, nodes: m0.nodes.map((n) => ({ ...n })), edges: m0.edges.map((e) => ({ ...e })) };
  const movidas: string[] = [];
  const empujadas = new Set<string>();
  const pendientes = new Set(ids);
  const elipses = blobs(m0);

  for (const id of ids) {
    const nodo = m.nodes.find((n) => n.id === id);
    if (!nodo || typeof nodo.x !== "number") continue;
    const cs = cajas(m);
    const yo = cs.find((c) => c.id === id)!;
    const madre = yo.container ? cs.find((c) => c.id === yo.container) : undefined;
    // Obstáculos: cajas ya asentadas (las pendientes todavía se van a mover).
    const otras = cs.filter((c) => c.id !== id && !c.esContenedor && !(pendientes.has(c.id) && c.id !== id));
    // Contenedores ajenos: ni el propio ni los que lo envuelven (anidados).
    const ajenas = cs.filter((c) => c.esContenedor && c.id !== madre?.id && !(madre && dentroDe(madre, c)));
    const rels = relaciones(m);
    const mias = new Set(rels.filter((r) => r.fuente === id || r.destino === id).map((r) => r.id));
    const vecinos = rels
      .filter((r) => mias.has(r.id))
      .map((r) => cs.find((c) => c.id === (r.fuente === id ? r.destino : r.fuente)))
      .filter((c): c is Caja => !!c && !pendientes.has(c.id));
    const ancla = vecinos.length
      ? { x: avg(vecinos.map((v) => centro(v).x)) - yo.width / 2, y: avg(vecinos.map((v) => centro(v).y)) - yo.height / 2 }
      : { x: yo.x, y: yo.y };

    const libre = (c: Caja) =>
      otras.every((o) => interseccion(c, o, HOLGURA / 2) === 0) &&
      (madre
        ? elipses.has(madre.id)
          ? contiene(madre, c, true, 12)
          : dentroDe(c, { ...madre, y: madre.y + CABECERA, height: madre.height - CABECERA }, 12)
        : true) &&
      ajenas.every((a) => interseccion(c, a, 8) === 0);

    let mejor: { c: Caja; s: number } | undefined;
    let vistos = 0;
    for (const p of espiral(ancla)) {
      const c = { ...yo, x: Math.round(p.x), y: Math.round(p.y) };
      if (!libre(c)) continue;
      const cs2 = cs.map((o) => (o.id === id ? c : o));
      const s = costeLocal(cs2, rels.map((r) => (mias.has(r.id) ? { ...r, puntos: undefined } : r)), mias) +
        Math.hypot(c.x - ancla.x, c.y - ancla.y) / 400;
      if (!mejor || s < mejor.s) mejor = { c, s };
      if (++vistos >= 80) break;
    }

    if (!mejor && madre) {
      // Sin hueco: el contenedor crece por abajo y empuja lo que está debajo.
      const hijas = cs.filter((c) => c.container === madre.id && c.id !== id && !pendientes.has(c.id));
      const fondo = Math.max(madre.y + CABECERA, ...hijas.map((h) => h.y + h.height));
      const c = { ...yo, x: Math.round(ancla.x < madre.x ? madre.x + 24 : Math.min(ancla.x, madre.x + madre.width - yo.width - 24)), y: fondo + HOLGURA };
      const delta = c.y + c.height + 24 - (madre.y + madre.height);
      if (delta > 0) m = empujar(m, madre, delta, empujadas);
      mejor = { c, s: 0 };
    }
    if (!mejor) continue;
    m = { ...m, nodes: m.nodes.map((n) => (n.id === id ? { ...n, x: mejor!.c.x, y: mejor!.c.y } : n)) };
    movidas.push(id);
    pendientes.delete(id);
  }

  return { model: rutearTocadas(m, new Set([...movidas, ...empujadas])), movidas, empujadas: [...empujadas] };
}

/** Agranda `madre` y baja `delta` todo lo que estaba debajo de ella (bandas apiladas). */
function empujar(m: DiagramModel, madre: Caja, delta: number, empujadas: Set<string>): DiagramModel {
  const borde = madre.y + madre.height;
  const debajo = new Set(
    cajas(m)
      .filter((c) => c.id !== madre.id && c.y >= borde - 1 && c.container !== madre.id)
      .map((c) => c.id)
  );
  debajo.forEach((id) => empujadas.add(id));
  empujadas.add(madre.id);
  return {
    ...m,
    nodes: m.nodes.map((n) =>
      n.id === madre.id
        ? { ...n, height: (n.height ?? madre.height) + delta }
        : debajo.has(n.id)
          ? { ...n, y: (n.y ?? 0) + delta }
          : n
    ),
  };
}

/** Re-rutea SOLO las relaciones que tocan cajas movidas; las demás quedan fijas. */
function rutearTocadas(m: DiagramModel, tocadas: Set<string>): DiagramModel {
  const rels = relaciones(m);
  const afectadas = new Set(rels.filter((r) => tocadas.has(r.fuente) || tocadas.has(r.destino)).map((r) => r.id));
  if (!afectadas.size) return m;
  const fijas = new Set(rels.filter((r) => !afectadas.has(r.id)).map((r) => r.id));
  const limpias = rels.map((r) => (afectadas.has(r.id) ? { ...r, puntos: undefined } : r));
  const rutas = rutarRelaciones(cajas(m), limpias, { fijas, ahora: () => 0 });
  return {
    ...m,
    edges: m.edges.map((e, i) => {
      const id = idDeRelacion(i);
      if (!afectadas.has(id)) return e;
      const q = rutas.get(id);
      const { midpoints: _m, ...resto } = e;
      return q?.length ? { ...resto, midpoints: q, routing: "orthogonal" as const, geometriaAuto: true } : resto;
    }),
  };
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
