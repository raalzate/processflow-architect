/**
 * @fileOverview Problemas del lienzo con nombre propio (PURO). #815.
 *
 * Quién tapa a quién, qué caja se sale de su contenedor (un óvalo se mide como
 * óvalo), qué línea atraviesa qué caja. Es lo que decide qué se reubica.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import { blobs, cajas, contiene, interseccion, seCortan, segmentoPisaCaja, trazos } from "./geometria";

export type TipoProblema = "cajas-encimadas" | "linea-sobre-caja" | "cruce" | "fuera-de-contenedor";

export interface Problema {
  tipo: TipoProblema;
  /** Cajas implicadas (la que conviene mover va PRIMERO). */
  ids: string[];
  detalle: string;
}

const nombre = (m: DiagramModel, id: string) => m.nodes.find((n) => n.id === id)?.nombre ?? id;

/**
 * Problemas con nombre propio. `nuevas` dice qué cajas son recientes: en un par
 * encimado se propone mover la nueva y respetar la que puso el humano.
 */
export function problemas(m: DiagramModel, nuevas: Set<string> = new Set()): Problema[] {
  const out: Problema[] = [];
  const cs = cajas(m);
  const porId = new Map(cs.map((c) => [c.id, c]));
  const hojas = cs.filter((c) => !c.esContenedor);
  const edgeName = (r: { fuente: string; destino: string }) => `«${nombre(m, r.fuente)}»→«${nombre(m, r.destino)}»`;

  for (let i = 0; i < hojas.length; i++)
    for (let j = i + 1; j < hojas.length; j++) {
      const [a, b] = [hojas[i], hojas[j]];
      const area = interseccion(a, b);
      if (!area) continue;
      const pct = Math.round((100 * area) / Math.min(a.width * a.height, b.width * b.height));
      const mover = nuevas.has(a.id) && !nuevas.has(b.id) ? [a.id, b.id] : [b.id, a.id];
      out.push({ tipo: "cajas-encimadas", ids: mover, detalle: `«${nombre(m, mover[0])}» tapa ${pct}% de «${nombre(m, mover[1])}»` });
    }

  const elipses = blobs(m);
  for (const c of hojas) {
    const madre = c.container ? porId.get(c.container) : undefined;
    if (madre && !contiene(madre, c, elipses.has(madre.id)))
      out.push({ tipo: "fuera-de-contenedor", ids: [c.id, madre.id], detalle: `«${nombre(m, c.id)}» se sale de «${nombre(m, madre.id)}»` });
  }

  const ts = [...trazos(m).values()];
  for (const t of ts) {
    const pisada = hojas.find(
      (c) => c.id !== t.rel.fuente && c.id !== t.rel.destino && t.segs.some((s) => segmentoPisaCaja(s, c))
    );
    if (pisada) out.push({ tipo: "linea-sobre-caja", ids: [pisada.id, t.rel.fuente, t.rel.destino], detalle: `${edgeName(t.rel)} atraviesa «${nombre(m, pisada.id)}»` });
  }
  for (let i = 0; i < ts.length; i++)
    for (let j = i + 1; j < ts.length; j++) {
      const [a, b] = [ts[i].rel, ts[j].rel];
      if (a.fuente === b.fuente || a.fuente === b.destino || a.destino === b.fuente || a.destino === b.destino) continue;
      if (ts[i].segs.some((s) => ts[j].segs.some((o) => seCortan(s, o))))
        out.push({ tipo: "cruce", ids: [a.destino, b.destino, a.fuente, b.fuente], detalle: `${edgeName(a)} cruza ${edgeName(b)}` });
    }
  return out;
}
