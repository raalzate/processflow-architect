/**
 * @fileOverview Recorrido del cursor del agente sobre lo que cambió (PURO). #815.
 *
 * Un `set-graph` anunciaba «reemplazó la vista» sin señalar nada
 * (agent-presence.ts). Del DIFF antes→después sale un recorrido de paradas con
 * la MISMA forma (`AgentTarget`) que ya dibuja `PresenceLayer`.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import type { AgentTarget } from "../../mcp/agent-presence";
import { cajas, centro, type Caja } from "./geometria";

/** Movimiento mínimo que cuenta como "moví esta caja". */
const UMBRAL_MOVIDA = 12;
/** Tope de paradas: más es ruido; lo que sobra se agrupa en una. */
export const MAX_PARADAS = 8;

export interface Parada extends AgentTarget {
  pointer: { x: number; y: number } | null;
}

export function recorridoDeCambios(antes: DiagramModel, despues: DiagramModel): { paradas: Parada[]; recorridoPx: number; cambios: number } {
  const ca = new Map(cajas(antes).map((c) => [c.id, c]));
  const cd = new Map(cajas(despues).map((c) => [c.id, c]));
  const nombre = (id: string) => (despues.nodes.find((n) => n.id === id) ?? antes.nodes.find((n) => n.id === id))?.nombre ?? id;
  const en = (c: Caja, note: string): Parada => ({ pointer: centro(c), selectedIds: [c.id], anchorId: c.id, note });

  const nuevas: Parada[] = [], movidas: Parada[] = [], quitadas: Parada[] = [];
  for (const [id, c] of cd) {
    if (c.esContenedor) continue;
    const prev = ca.get(id);
    if (!prev) nuevas.push(en(c, `agregó «${nombre(id)}»`));
    else if (Math.hypot(c.x - prev.x, c.y - prev.y) > UMBRAL_MOVIDA) movidas.push(en(c, `movió «${nombre(id)}»`));
  }
  // Un contenedor que cambió de lugar o de tamaño también se señala: es lo que más cambia a la vista.
  for (const [id, c] of cd) {
    const prev = ca.get(id);
    if (!c.esContenedor || !prev) continue;
    const delta = Math.max(Math.abs(c.x - prev.x), Math.abs(c.y - prev.y), Math.abs(c.width - prev.width), Math.abs(c.height - prev.height));
    if (delta > UMBRAL_MOVIDA) movidas.unshift({ pointer: { x: c.x + c.width / 2, y: c.y + 16 }, selectedIds: [id], anchorId: id, note: `ajustó «${nombre(id)}»` });
  }
  for (const [id, c] of ca) if (!cd.has(id) && !c.esContenedor) quitadas.push({ pointer: centro(c), selectedIds: [], note: `quitó «${nombre(id)}»` });

  const cambios = nuevas.length + movidas.length + quitadas.length;
  // Prioridad: lo nuevo y lo quitado se cuentan uno por uno; lo movido llena lo que queda.
  let paradas = [...nuevas, ...quitadas];
  const lugar = Math.max(0, MAX_PARADAS - paradas.length);
  if (movidas.length <= lugar) paradas.push(...movidas);
  else {
    paradas.push(...movidas.slice(0, Math.max(0, lugar - 1)));
    const resto = movidas.slice(Math.max(0, lugar - 1));
    const pts = resto.map((p) => p.pointer!);
    paradas.push({
      pointer: { x: avg(pts.map((p) => p.x)), y: avg(pts.map((p) => p.y)) },
      selectedIds: resto.flatMap((p) => p.selectedIds),
      note: `reacomodó ${resto.length} cajas`,
    });
  }
  paradas = paradas.slice(0, MAX_PARADAS);

  // Orden por vecino más cercano desde arriba-izquierda: el cursor no zigzaguea.
  const orden: Parada[] = [];
  let pos = { x: -Infinity, y: -Infinity };
  const quedan = [...paradas];
  if (quedan.length) pos = quedan.reduce((a, b) => (a.pointer!.y + a.pointer!.x <= b.pointer!.y + b.pointer!.x ? a : b)).pointer!;
  let recorridoPx = 0;
  while (quedan.length) {
    let k = 0;
    quedan.forEach((p, i) => {
      if (dist(p.pointer!, pos) < dist(quedan[k].pointer!, pos)) k = i;
    });
    const [p] = quedan.splice(k, 1);
    if (orden.length) recorridoPx += dist(p.pointer!, pos);
    orden.push(p);
    pos = p.pointer!;
  }
  return { paradas: orden, recorridoPx: Math.round(recorridoPx), cambios };
}

/**
 * Recorrido de CONSTRUCCIÓN (#824): sobre una vista que estaba vacía, «agregó X»
 * de a uno eran 8 cajas al azar de 30. Se recorre como se lee: cada contenedor
 * de primer nivel, de arriba abajo y de izquierda a derecha, seleccionando lo que
 * se armó ahí; al final, lo que quedó suelto afuera.
 */
export function recorridoDeConstruccion(m: DiagramModel): Parada[] {
  const todas = cajas(m);
  const porId = new Map(todas.map((c) => [c.id, c]));
  const nombre = (id: string) => m.nodes.find((n) => n.id === id)?.nombre ?? id;
  // El contenedor de primer nivel de cada caja.
  const raiz = (c: Caja): string | undefined => {
    let actual = c.container;
    const vistos = new Set<string>();
    while (actual && porId.get(actual)?.container && !vistos.has(actual)) {
      vistos.add(actual);
      actual = porId.get(actual)!.container;
    }
    return actual;
  };
  const hojas = todas.filter((c) => !c.esContenedor);
  const primerNivel = todas
    .filter((c) => c.esContenedor && !c.container)
    .sort((a, b) => a.y - b.y || a.x - b.x);

  const paradas: Parada[] = [];
  for (const c of primerNivel) {
    const dentro = hojas.filter((h) => raiz(h) === c.id);
    if (!dentro.length) continue;
    paradas.push({
      pointer: { x: c.x + c.width / 2, y: c.y + 16 },
      selectedIds: [c.id, ...dentro.map((h) => h.id)],
      anchorId: c.id,
      note: `armó «${nombre(c.id)}»: ${dentro.length} elemento(s)`,
    });
  }
  const sueltas = hojas.filter((h) => !raiz(h));
  if (sueltas.length) {
    const pts = sueltas.map(centro);
    paradas.push({
      pointer: { x: avg(pts.map((p) => p.x)), y: avg(pts.map((p) => p.y)) },
      selectedIds: sueltas.map((h) => h.id),
      note: sueltas.length === 1 ? `sumó «${nombre(sueltas[0].id)}»` : `sumó ${sueltas.length} elementos sueltos`,
    });
  }
  if (paradas.length <= MAX_PARADAS) return paradas;
  // Más contenedores que paradas: los últimos se agrupan en una.
  const resto = paradas.slice(MAX_PARADAS - 1);
  const pts = resto.map((p) => p.pointer!);
  return [
    ...paradas.slice(0, MAX_PARADAS - 1),
    {
      pointer: { x: avg(pts.map((p) => p.x)), y: avg(pts.map((p) => p.y)) },
      selectedIds: resto.flatMap((p) => p.selectedIds),
      note: `armó ${resto.length} grupos más`,
    },
  ];
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
