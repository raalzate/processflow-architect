/**
 * @fileOverview La REVISIÓN del modelo sobre el lienzo (PURO). #835.
 *
 * El agente de disposición mide y decide con código, pero no «mira» el
 * diagrama como lo mira una persona: no sabe que la caja de un sistema externo
 * quedó en la otra punta del lienzo, lejos de lo único que conecta. El modelo
 * (Claude Code o la IA configurada) sí puede razonar eso si se le cuenta lo que
 * se ve: dónde está cada grupo, qué líneas se cruzan, cuáles son largas o pasan
 * por encima de una caja.
 *
 * El modelo PROPONE movimientos («mover X junto a Y»); el código los prueba,
 * los mide y cierra cada uno como hipótesis. Una propuesta mala se descarta con
 * su medida: lo peor que puede pasar es que no sirva, nunca que empeore el lienzo.
 */
import { fromGraphData, type DiagramModel } from "../../mcp/diagram-builder";
import { isContainerType } from "../../mcp/catalog";
import type { NotationId } from "../../notations";
import type { GraphData } from "../../types";
import { conTamanos } from "./ordenar";
import { cajas, centro, segmentoPisaCaja, trazos, type Caja } from "./geometria";
import { crucesVisibles } from "./perceptual";

export interface Propuesta {
  /** Nombre de la caja a mover. */
  mover: string;
  /** Nombre de la caja junto a la que debería quedar. */
  juntoA: string;
}

/** Cuántos problemas de cada clase se le cuentan al modelo: el resto es ruido. */
const MAX_POR_CLASE = 8;
/** Máximo de propuestas que se prueban por ronda. */
export const MAX_PROPUESTAS = 5;

/** «arriba a la izquierda», «al centro», … según el tercio del lienzo. */
function zona(c: Caja, x0: number, y0: number, w: number, h: number): string {
  const p = centro(c);
  const fila = ["arriba", "al medio", "abajo"][Math.min(2, Math.floor(((p.y - y0) / Math.max(h, 1)) * 3))];
  const col = ["a la izquierda", "al centro", "a la derecha"][Math.min(2, Math.floor(((p.x - x0) / Math.max(w, 1)) * 3))];
  return fila === "al medio" && col === "al centro" ? "en el centro" : `${fila} ${col}`;
}

/** Las cajas que la revisión puede mover o nombrar: todo lo que no es un grupo. */
export const cajasMovibles = (m: DiagramModel): string[] =>
  m.nodes.filter((n) => !isContainerType(n.tipo_elemento)).map((n) => n.nombre);

/**
 * Lo que recibe el modelo para revisar una vista. El chat del Constructor y el
 * menú Organizar (#837) le cuentan lo mismo: que una puerta mire otro lienzo
 * que la otra es cómo se separan sin que nadie lo note.
 */
export function entradaDeRevision(
  graph: GraphData,
  notation: NotationId
): { informe: string; cajas: string[]; notation: NotationId } {
  const modelo = conTamanos(fromGraphData(graph, notation), notation);
  return { informe: informeVisual(modelo), cajas: cajasMovibles(modelo), notation };
}

/**
 * Lo que ve una persona en el lienzo, en palabras: dónde quedó cada grupo y cada
 * caja suelta, y los problemas con nombre propio. Es el insumo de la revisión.
 */
export function informeVisual(m: DiagramModel): string {
  const cs = cajas(m);
  if (!cs.length) return "El lienzo está vacío.";
  const nombre = new Map(m.nodes.map((n) => [n.id, n.nombre]));
  const x0 = Math.min(...cs.map((c) => c.x)), y0 = Math.min(...cs.map((c) => c.y));
  const w = Math.max(...cs.map((c) => c.x + c.width)) - x0, h = Math.max(...cs.map((c) => c.y + c.height)) - y0;
  const porLectura = (a: Caja, b: Caja) => a.y - b.y || a.x - b.x;
  const hojas = cs.filter((c) => !c.esContenedor);
  const ancho = hojas.reduce((s, c) => s + c.width, 0) / Math.max(hojas.length, 1);

  const porId = new Map(cs.map((c) => [c.id, c]));
  /** El grupo de primer nivel que envuelve a la caja (o ella misma si está suelta). */
  const raiz = (c: Caja): string => {
    let r = c;
    const vistos = new Set<string>();
    while (r.container && porId.get(r.container) && !vistos.has(r.id)) {
      vistos.add(r.id);
      r = porId.get(r.container)!;
    }
    return r.id;
  };

  const lineas: string[] = [];
  const grupos = cs.filter((c) => c.esContenedor && !c.container).sort(porLectura);
  if (grupos.length) {
    lineas.push("Grupos:");
    for (const g of grupos) {
      const dentro = hojas.filter((c) => raiz(c) === g.id).sort(porLectura).map((c) => nombre.get(c.id));
      lineas.push(`- «${nombre.get(g.id)}» (${zona(g, x0, y0, w, h)}): ${dentro.join(", ") || "vacío"}`);
    }
  }
  const sueltas = hojas.filter((c) => !c.container).sort(porLectura);
  if (sueltas.length) {
    lineas.push("Cajas sueltas (fuera de todo grupo):");
    for (const c of sueltas) lineas.push(`- «${nombre.get(c.id)}» (${zona(c, x0, y0, w, h)})`);
  }

  const rel = (r: { fuente: string; destino: string }) => `«${nombre.get(r.fuente)}»→«${nombre.get(r.destino)}»`;
  const problemas: string[] = [];
  for (const c of crucesVisibles(m).slice(0, MAX_POR_CLASE)) problemas.push(`- cruce: ${rel(c.a)} con ${rel(c.b)}`);
  const ts = [...trazos(m).values()];
  const largos = ts
    .map((t) => ({ t, largo: t.segs.reduce((s, [a, b]) => s + Math.hypot(b.x - a.x, b.y - a.y), 0) / ancho }))
    .filter((x) => x.largo > 3)
    .sort((a, b) => b.largo - a.largo)
    .slice(0, MAX_POR_CLASE);
  for (const { t, largo } of largos) problemas.push(`- línea larga (${largo.toFixed(1)} anchos de caja): ${rel(t.rel)}`);
  let sobre = 0;
  for (const t of ts) {
    if (sobre >= MAX_POR_CLASE) break;
    const pisada = hojas.find((c) => c.id !== t.rel.fuente && c.id !== t.rel.destino && t.segs.some((s) => segmentoPisaCaja(s, c)));
    if (pisada) {
      problemas.push(`- línea sobre la caja «${nombre.get(pisada.id)}»: ${rel(t.rel)}`);
      sobre++;
    }
  }
  lineas.push(problemas.length ? "Problemas que se ven:" : "No se ven cruces, líneas largas ni líneas sobre cajas.");
  lineas.push(...problemas);
  return lineas.join("\n");
}

const normalizar = (s: string) =>
  s
    .trim()
    .replace(/^[-*•\d.)\s]+/, "")
    .replace(/^["'«“`]+|["'»”`]+$/g, "")
    .trim()
    .toLowerCase();

/**
 * Lee las propuestas del modelo: una por línea, `mover: <caja> | junto a: <caja>`.
 * Un nombre que no existe, una caja junto a sí misma, un grupo o una línea mal
 * formada se descartan: el modelo no puede inventar cajas ni mover grupos con
 * esto (los grupos los prueba el agente).
 */
export function leerPropuestas(raw: string, cajasMovibles: string[]): Propuesta[] {
  const porNombre = new Map(cajasMovibles.map((n) => [normalizar(n), n]));
  const buscar = (s: string) => {
    const k = normalizar(s);
    if (porNombre.has(k)) return porNombre.get(k);
    // El modelo a veces recorta un nombre largo: vale si el prefijo es inequívoco.
    if (k.length < 6) return undefined;
    const prefijo = [...porNombre.entries()].filter(([n]) => n.startsWith(k));
    return prefijo.length === 1 ? prefijo[0][1] : undefined;
  };
  const out: Propuesta[] = [];
  for (const linea of raw.split("\n")) {
    const m1 = linea.match(/mover\s*:?\s*(.+?)\s*\|\s*junto\s+a\s*:?\s*(.+)$/i);
    if (!m1) continue;
    const mover = buscar(m1[1]), juntoA = buscar(m1[2]);
    if (!mover || !juntoA || mover === juntoA) continue;
    if (out.some((p) => p.mover === mover)) continue;
    out.push({ mover, juntoA });
    if (out.length >= MAX_PROPUESTAS) break;
  }
  return out;
}
