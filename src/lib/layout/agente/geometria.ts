/**
 * @fileOverview Geometría del lienzo para que el agente lo ordene (PURO). #815.
 *
 * Todo sale de la escena exacta (DiagramModel con x/y/w/h y quiebres), no de
 * píxeles: la app conoce cada caja, así que no hay nada que adivinar.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import { isContainerType } from "../../mcp/catalog";
import { isBlobContainer } from "../../notations";
import { cajasDelModelo, idDeRelacion, relacionesDelModelo } from "../modelo";
import {
  costeDeDisposicion,
  medirLegibilidad,
  recorrido,
  seCortan,
  segmentoPisaCaja,
  type Caja,
  type Legibilidad,
  type Punto,
  type Relacion,
} from "../metrics";

export type { Caja, Punto, Relacion };

/** Recorridos guardados (quiebres) por id de relación, como los mide el producto. */
export function rutasDe(m: DiagramModel): Map<string, Punto[]> {
  const r = new Map<string, Punto[]>();
  m.edges.forEach((e, i) => {
    if (e.midpoints?.length) r.set(idDeRelacion(i), e.midpoints);
  });
  return r;
}

export const cajas = (m: DiagramModel): Caja[] => cajasDelModelo(m);
export const relaciones = (m: DiagramModel): Relacion[] => relacionesDelModelo(m, rutasDe(m));
export const esContenedor = (m: DiagramModel, id: string) =>
  isContainerType(m.nodes.find((n) => n.id === id)?.tipo_elemento ?? "");

export const centro = (c: Caja): Punto => ({ x: c.x + c.width / 2, y: c.y + c.height / 2 });

/** Área encimada de dos cajas (0 si no se tocan). */
export function interseccion(a: Caja, b: Caja, margen = 0): number {
  const w = Math.min(a.x + a.width + margen, b.x + b.width + margen) - Math.max(a.x - margen, b.x - margen);
  const h = Math.min(a.y + a.height + margen, b.y + b.height + margen) - Math.max(a.y - margen, b.y - margen);
  return w > 0 && h > 0 ? w * h : 0;
}

export const dentroDe = (hija: Caja, madre: Caja, pad = 0) =>
  hija.x >= madre.x + pad &&
  hija.y >= madre.y + pad &&
  hija.x + hija.width <= madre.x + madre.width - pad &&
  hija.y + hija.height <= madre.y + madre.height - pad;

/** Contenedores que se dibujan como ELIPSE (containerStyle "blob"). */
export const blobs = (m: DiagramModel): Set<string> =>
  new Set(m.nodes.filter((n) => isBlobContainer(n.tipo_elemento)).map((n) => n.id));

/**
 * ¿La caja cabe dentro de su contenedor TAL COMO SE DIBUJA? Una elipse no llena
 * su rectángulo: una caja en la esquina del rectángulo queda afuera del óvalo.
 */
export function contiene(madre: Caja, hija: Caja, elipse: boolean, pad = 0): boolean {
  if (!elipse) return dentroDe(hija, madre, pad);
  const a = madre.width / 2 - pad, b = madre.height / 2 - pad;
  if (a <= 0 || b <= 0) return false;
  const cx = madre.x + madre.width / 2, cy = madre.y + madre.height / 2;
  return [
    [hija.x, hija.y],
    [hija.x + hija.width, hija.y],
    [hija.x, hija.y + hija.height],
    [hija.x + hija.width, hija.y + hija.height],
  ].every(([x, y]) => ((x - cx) / a) ** 2 + ((y - cy) / b) ** 2 <= 1);
}

export interface Medida extends Legibilidad {
  /** Pares de cajas (no contenedores) encimadas. Legibilidad no lo mide. */
  encimadas: number;
  /** Cajas que se salen de su contenedor. */
  fuera: number;
  coste: number;
}

/** Costo = el del producto + lo que el producto no mide (cajas tapadas, desbordes). */
export function medir(m: DiagramModel): Medida {
  const cs = cajas(m);
  const l = medirLegibilidad(cs, relaciones(m));
  const hojas = cs.filter((c) => !c.esContenedor);
  let encimadas = 0;
  for (let i = 0; i < hojas.length; i++)
    for (let j = i + 1; j < hojas.length; j++) if (interseccion(hojas[i], hojas[j]) > 0) encimadas++;
  const porId = new Map(cs.map((c) => [c.id, c]));
  const elipses = blobs(m);
  const fuera = hojas.filter((c) => c.container && porId.get(c.container) && !contiene(porId.get(c.container)!, c, elipses.has(c.container))).length;
  return { ...l, encimadas, fuera, coste: costeDeDisposicion(l) + 3 * encimadas + 2 * fuera };
}

type Seg = [Punto, Punto];
const segs = (p: Punto[]): Seg[] => p.slice(1).map((b, i) => [p[i], b] as Seg);

/** Trazos dibujables por id de relación. */
export function trazos(m: DiagramModel): Map<string, { rel: Relacion; segs: Seg[] }> {
  const porId = new Map(cajas(m).map((c) => [c.id, c]));
  const out = new Map<string, { rel: Relacion; segs: Seg[] }>();
  for (const r of relaciones(m)) {
    if (r.fuente === r.destino) continue;
    const p = recorrido(r, porId);
    if (p) out.set(r.id, { rel: r, segs: segs(p) });
  }
  return out;
}

export { seCortan, segmentoPisaCaja };
