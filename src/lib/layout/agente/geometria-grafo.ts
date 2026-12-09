/**
 * @fileOverview La GEOMETRÍA de una vista, separada de su estructura (PURO). 031 · #826.
 *
 * Dos cosas que el agente de disposición necesita y que reemplazar la vista no
 * da: `set_view_graph` funde lo nuevo con lo que había y conserva la posición
 * vigente de cada caja, así que no sirve para DESHACER un reacomodo ni para
 * publicar uno.
 *
 *  - `copiarGeometria`: posiciones, tamaños y trazos de un grafo sobre otro con
 *    la misma estructura (por id de nodo, nombre de contenedor y extremos de
 *    cada relación). Nada más viaja: specs, docs y estilos quedan como estaban.
 *  - `trazarVista`: el trazo de toda la vista, como Relaciones → Toda la vista.
 */
import type { GraphData } from "../../types";

/** Campos de una relación que son geometría (dónde y cómo se dibuja). */
const GEO_ARISTA = ["midpoints", "midpoint", "sourceAnchor", "targetAnchor", "routing", "geometriaAuto"] as const;

type Arista = Record<string, unknown> & { fuente?: string; destino?: string };
type Caja = Record<string, unknown> & { id?: string; x?: number; y?: number; width?: number; height?: number };

/** Las relaciones del grafo con una clave estable: extremos + orden de aparición. */
function claves(g: GraphData): Map<string, Arista> {
  const vistas = new Map<string, number>();
  const out = new Map<string, Arista>();
  const todas = [
    ...(g.big_picture?.aristas ?? []),
    ...(g.agregados ?? []).flatMap((a) => a.aristas ?? []),
    ...(g.politicas_inter_agregados ?? []),
  ] as Arista[];
  for (const e of todas) {
    const base = `${e.fuente}→${e.destino}`;
    const n = vistas.get(base) ?? 0;
    vistas.set(base, n + 1);
    out.set(`${base}#${n}`, e);
  }
  return out;
}

/** Recorre cada relación del grafo con su clave, para reescribirla. */
function mapAristas(g: GraphData, f: (e: Arista, clave: string) => Arista): GraphData {
  const vistas = new Map<string, number>();
  const una = (e: Arista) => {
    const base = `${e.fuente}→${e.destino}`;
    const n = vistas.get(base) ?? 0;
    vistas.set(base, n + 1);
    return f(e, `${base}#${n}`);
  };
  // El orden de recorrido es el mismo que el de `claves`.
  const bp = (g.big_picture?.aristas ?? []).map((e) => una(e as Arista));
  const ag = (g.agregados ?? []).map((a) => (a.aristas ?? []).map((e) => una(e as Arista)));
  const pol = (g.politicas_inter_agregados ?? []).map((e) => una(e as Arista));
  return {
    ...g,
    big_picture: g.big_picture && { ...g.big_picture, aristas: bp as never },
    agregados: (g.agregados ?? []).map((a, i) => ({ ...a, aristas: ag[i] as never })),
    politicas_inter_agregados: pol as never,
  };
}

const posicion = (n: Caja, de: Caja | undefined): Caja =>
  de ? { ...n, x: de.x, y: de.y, ...(de.width ? { width: de.width, height: de.height } : {}) } : n;

/** Copia la geometría de `fuente` sobre `destino`, que conserva todo lo demás. */
export function copiarGeometria(destino: GraphData, fuente: GraphData): GraphData {
  const nodos = new Map<string, Caja>();
  for (const n of [...(fuente.big_picture?.nodos ?? []), ...(fuente.agregados ?? []).flatMap((a) => a.nodos ?? [])] as Caja[])
    if (n.id) nodos.set(n.id, n);
  const contenedores = new Map((fuente.agregados ?? []).map((a) => [a.nombre_agregado, a as unknown as Caja]));
  const aristas = claves(fuente);

  const conCajas: GraphData = {
    ...destino,
    big_picture: destino.big_picture && {
      ...destino.big_picture,
      nodos: (destino.big_picture.nodos ?? []).map((n) => posicion(n as Caja, nodos.get(n.id)) as typeof n),
    },
    agregados: (destino.agregados ?? []).map((a) => ({
      ...(posicion(a as unknown as Caja, contenedores.get(a.nombre_agregado)) as unknown as typeof a),
      nodos: (a.nodos ?? []).map((n) => posicion(n as Caja, nodos.get(n.id)) as typeof n),
    })),
  };
  return mapAristas(conCajas, (e, clave) => {
    const de = aristas.get(clave);
    if (!de) return e;
    const out: Arista = { ...e };
    for (const k of GEO_ARISTA) {
      if (de[k] === undefined) delete out[k];
      else out[k] = de[k];
    }
    return out;
  });
}

export type Trazo = "straight" | "curved" | "orthogonal";

/**
 * El trazo de TODA la vista. Los quiebres que calculó una disposición se
 * sueltan —eran de otro trazo—; los que puso una persona se respetan, como en
 * el menú Relaciones → Toda la vista.
 */
export function trazarVista(g: GraphData, trazo: Trazo): { graph: GraphData; cambiadas: number } {
  let cambiadas = 0;
  const graph = mapAristas(g, (e) => {
    const auto = e.geometriaAuto === true;
    if (e.routing === trazo && !auto) return e;
    cambiadas++;
    const out: Arista = { ...e, routing: trazo };
    if (auto) {
      delete out.midpoints;
      delete out.midpoint;
      delete out.geometriaAuto;
    }
    return out;
  });
  return { graph, cambiadas };
}
