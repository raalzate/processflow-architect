/**
 * @fileOverview Los GESTOS del agente sobre el lienzo (PURO).
 *
 * El agente de disposición decide de a una cosa por vez (#833), pero el lienzo
 * aplicaba cada decisión de golpe: las cajas se teletransportaban y el cursor
 * llegaba medio segundo después, anclado a donde ya estaban. Nadie veía a nadie
 * mover nada. Una persona no trabaja así: va con el mouse hasta la caja, la
 * toma, la arrastra hasta su lugar y la suelta; si son muchas, las selecciona
 * juntas y las lleva de una vez.
 *
 * Acá se decide ese trabajo como datos: qué cajas cambiaron entre dos estados
 * del lienzo (`gestosEntre`), en qué orden y a qué velocidad las mueve una
 * persona (`planDeGestos`), y dónde están el cursor y cada caja en cada
 * milisegundo (`estadoEn`). La app sólo reproduce el plan cuadro a cuadro por
 * el canal de presencia, el mismo con el que un colaborador humano arrastra.
 */
import type { GraphData } from "../../types";

export interface Punto {
  x: number;
  y: number;
}
export interface Rect extends Punto {
  width: number;
  height: number;
}
export interface Gesto {
  /** La caja que se toma y, si es un grupo, las que viajan con él. */
  ids: string[];
  nombre: string;
  desde: Rect;
  hasta: Rect;
  /** Cajas dentro del grupo que viajan con él: su lugar relativo al grupo. */
  arrastra: { id: string; dx: number; dy: number; width: number; height: number }[];
}
export type Fase = "viaja" | "toma" | "arrastra" | "suelta";
export interface Tramo {
  fase: Fase;
  inicio: number;
  duracion: number;
  /** Índice del lote de gestos que mueve este tramo (los `viaja` van al lote siguiente). */
  lote: number;
  desde: Punto;
  hasta: Punto;
}
export interface PlanDeGestos {
  lotes: Gesto[][];
  tramos: Tramo[];
  duracion: number;
  /** Dónde queda el cursor al terminar. */
  fin: Punto;
}
export interface EstadoDeGesto {
  pointer: Punto;
  selectedIds: string[];
  /** Cajas en mano, donde están ahora: el lienzo las pinta ahí. */
  moving: (Rect & { id: string })[];
  /** Cuántos lotes ya se soltaron: lo que el lienzo puede guardar. */
  listos: number;
  nota?: string;
}

/** Cajas que se arrastran de a una; con más, el resto se toma junto (selección múltiple). */
export const MAX_DE_A_UNA = 5;
/** Lo más que dura el trabajo de una decisión: con más, todo se acelera. */
export const PRESUPUESTO_MS = 7000;
const TOMA_MS = 220;
const SUELTA_MS = 180;
/** px/ms: el cursor viaja más rápido de lo que arrastra, como una mano. */
const VEL_VIAJE = 1.5;
const VEL_ARRASTRE = 1;
const QUIETO = 0.5;

const centro = (r: Rect): Punto => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const dist = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y);
const entre = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** Arranca y frena suave: así se mueve una mano, no una máquina. */
const suave = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mezcla = (a: number, b: number, t: number) => a + (b - a) * t;

interface CajaDeGrafo extends Rect {
  id: string;
  nombre: string;
  grupo?: string;
}

function cajasDe(g: GraphData): Map<string, CajaDeGrafo> {
  const out = new Map<string, CajaDeGrafo>();
  const poner = (n: any, grupo?: string) => {
    if (typeof n?.x !== "number" || typeof n?.y !== "number") return;
    out.set(n.id, { id: n.id, nombre: n.nombre ?? n.id, grupo, x: n.x, y: n.y, width: n.width ?? 180, height: n.height ?? 80 });
  };
  for (const n of g.big_picture?.nodos ?? []) poner(n);
  for (const a of g.agregados ?? []) {
    // El mismo id que le da el lienzo a un contenedor (serialize.ts).
    const id = a.id || `agg-${a.nombre_agregado}`;
    poner({ ...a, id, nombre: a.nombre_agregado });
    for (const n of a.nodos ?? []) poner(n, id);
  }
  return out;
}

const cambio = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) > QUIETO || Math.abs(a.y - b.y) > QUIETO || Math.abs(a.width - b.width) > QUIETO || Math.abs(a.height - b.height) > QUIETO;

/**
 * Lo que una persona tendría que mover para pasar de `antes` a `despues`, en el
 * orden en que lo haría: siempre la caja más cercana a donde tiene la mano.
 */
export function gestosEntre(antes: GraphData, despues: GraphData, cursor?: Punto): Gesto[] {
  const a = cajasDe(antes);
  const d = cajasDe(despues);
  const sueltos: Gesto[] = [];
  const llevadas = new Set<string>();
  const grupos = new Set((antes.agregados ?? []).map((g) => g.id || `agg-${g.nombre_agregado}`));
  // Primero los grupos: al moverlo, lo que va adentro viaja con él.
  for (const [id, de] of a) {
    const ha = d.get(id);
    if (!ha || !cambio(de, ha) || !grupos.has(id)) continue;
    const ddx = ha.x - de.x;
    const ddy = ha.y - de.y;
    const arrastra: Gesto["arrastra"] = [];
    for (const hijo of a.values()) {
      if (hijo.grupo !== id) continue;
      const h2 = d.get(hijo.id);
      if (!h2 || Math.abs(h2.x - hijo.x - ddx) > 1 || Math.abs(h2.y - hijo.y - ddy) > 1) continue;
      arrastra.push({ id: hijo.id, dx: hijo.x - de.x, dy: hijo.y - de.y, width: hijo.width, height: hijo.height });
      llevadas.add(hijo.id);
    }
    sueltos.push({ ids: [id, ...arrastra.map((h) => h.id)], nombre: de.nombre, desde: rect(de), hasta: rect(ha), arrastra });
    llevadas.add(id);
  }
  for (const [id, de] of a) {
    const ha = d.get(id);
    if (llevadas.has(id) || !ha || !cambio(de, ha)) continue;
    sueltos.push({ ids: [id], nombre: de.nombre, desde: rect(de), hasta: rect(ha), arrastra: [] });
  }
  // La mano va a lo más cercano y, tras soltar, sigue desde donde soltó.
  const orden: Gesto[] = [];
  let mano = cursor ?? (sueltos[0] ? centro(sueltos[0].desde) : { x: 0, y: 0 });
  const quedan = [...sueltos];
  while (quedan.length) {
    let mejor = 0;
    for (let i = 1; i < quedan.length; i++) if (dist(mano, centro(quedan[i].desde)) < dist(mano, centro(quedan[mejor].desde))) mejor = i;
    const [g] = quedan.splice(mejor, 1);
    orden.push(g);
    mano = centro(g.hasta);
  }
  return orden;
}

const rect = (c: Rect): Rect => ({ x: c.x, y: c.y, width: c.width, height: c.height });

/**
 * El plan de trabajo: viajar hasta la caja, tomarla, arrastrarla, soltarla. Más
 * de `MAX_DE_A_UNA` cajas: las que sobran se toman juntas en un solo arrastre.
 * Sin gestos y con `destino`, el cursor sólo viaja hasta ahí (ir a editar algo).
 */
export function planDeGestos(gestos: Gesto[], cursor: Punto, destino?: Punto, presupuesto = PRESUPUESTO_MS): PlanDeGestos {
  const lotes: Gesto[][] = gestos.length > MAX_DE_A_UNA
    ? [...gestos.slice(0, MAX_DE_A_UNA - 1).map((g) => [g]), gestos.slice(MAX_DE_A_UNA - 1)]
    : gestos.map((g) => [g]);
  const crudos: Omit<Tramo, "inicio">[] = [];
  let mano = cursor;
  lotes.forEach((lote, i) => {
    const toma = centro(lote[0].desde);
    const deja = centro(lote[0].hasta);
    crudos.push({ fase: "viaja", lote: i, desde: mano, hasta: toma, duracion: entre(dist(mano, toma) / VEL_VIAJE, 200, 800) });
    crudos.push({ fase: "toma", lote: i, desde: toma, hasta: toma, duracion: TOMA_MS * (lote.length > 1 ? 2 : 1) });
    crudos.push({ fase: "arrastra", lote: i, desde: toma, hasta: deja, duracion: entre(dist(toma, deja) / VEL_ARRASTRE, 350, 1100) });
    crudos.push({ fase: "suelta", lote: i, desde: deja, hasta: deja, duracion: SUELTA_MS });
    mano = deja;
  });
  if (!lotes.length && destino) {
    crudos.push({ fase: "viaja", lote: 0, desde: mano, hasta: destino, duracion: entre(dist(mano, destino) / VEL_VIAJE, 200, 800) });
    mano = destino;
  }
  const total = crudos.reduce((s, t) => s + t.duracion, 0);
  const escala = total > presupuesto ? presupuesto / total : 1;
  let t = 0;
  const tramos = crudos.map((c) => {
    const tramo = { ...c, duracion: c.duracion * escala, inicio: t };
    t += tramo.duracion;
    return tramo;
  });
  return { lotes, tramos, duracion: t, fin: mano };
}

function cajasEnMano(lote: Gesto[], k: number): (Rect & { id: string })[] {
  return lote.flatMap((g) => {
    const r = {
      x: mezcla(g.desde.x, g.hasta.x, k),
      y: mezcla(g.desde.y, g.hasta.y, k),
      width: mezcla(g.desde.width, g.hasta.width, k),
      height: mezcla(g.desde.height, g.hasta.height, k),
    };
    return [{ id: g.ids[0], ...r }, ...g.arrastra.map((h) => ({ id: h.id, x: r.x + h.dx, y: r.y + h.dy, width: h.width, height: h.height }))];
  });
}

const notaDe = (lote: Gesto[]) => (lote.length > 1 ? `moviendo ${lote.length} cajas` : `moviendo «${lote[0].nombre}»`);

/** Dónde están el cursor y las cajas en mano a los `ms` del plan. */
export function estadoEn(plan: PlanDeGestos, ms: number): EstadoDeGesto {
  const tramo = plan.tramos.find((t) => ms < t.inicio + t.duracion) ?? plan.tramos.at(-1);
  if (!tramo) return { pointer: plan.fin, selectedIds: [], moving: [], listos: 0 };
  const k = suave(entre((ms - tramo.inicio) / Math.max(tramo.duracion, 1), 0, 1));
  const fin = ms >= plan.duracion;
  const lote = plan.lotes[tramo.lote] ?? [];
  const listos = fin ? plan.lotes.length : tramo.lote;
  const ids = lote.flatMap((g) => g.ids);
  if (tramo.fase === "viaja") {
    return {
      pointer: { x: mezcla(tramo.desde.x, tramo.hasta.x, k), y: mezcla(tramo.desde.y, tramo.hasta.y, k) },
      selectedIds: [],
      moving: [],
      listos,
      ...(lote.length ? { nota: notaDe(lote) } : {}),
    };
  }
  const t = tramo.fase === "toma" ? 0 : tramo.fase === "suelta" ? 1 : k;
  const moving = cajasEnMano(lote, t);
  return { pointer: centro(moving[0]), selectedIds: ids, moving, listos, nota: notaDe(lote) };
}

/** El lienzo pinta las cajas en mano donde las lleva el agente; el resto, igual. */
export function enPantalla<T extends Punto>(nodos: Map<string, T>, moving: readonly (Rect & { id: string })[]): Map<string, T> {
  if (!moving.length) return nodos;
  const out = new Map(nodos);
  for (const m of moving) {
    const n = nodos.get(m.id);
    if (!n) continue;
    out.set(m.id, { ...n, x: m.x, y: m.y, ...("width" in n ? { width: m.width, height: m.height } : {}) });
  }
  return out;
}

/** El grafo con los gestos ya soltados: lo que el lienzo guarda tras cada uno. */
export function aplicarGestos(g: GraphData, gestos: readonly Gesto[]): GraphData {
  const pos = new Map<string, Rect>();
  for (const x of gestos) for (const m of cajasEnMano([x], 1)) pos.set(m.id, m);
  if (!pos.size) return g;
  const mover = <N extends { id?: string; x?: number; y?: number }>(n: N, id = n.id): N => {
    const p = id ? pos.get(id) : undefined;
    return p ? { ...n, x: p.x, y: p.y, width: p.width, height: p.height } : n;
  };
  return {
    ...g,
    big_picture: g.big_picture ? { ...g.big_picture, nodos: (g.big_picture.nodos ?? []).map((n) => mover(n)) } : g.big_picture,
    agregados: (g.agregados ?? []).map((a) => ({ ...mover(a, a.id || `agg-${a.nombre_agregado}`), nodos: (a.nodos ?? []).map((n) => mover(n)) })),
  };
}

/** El centro de una caja del grafo, para ir con el cursor a editarla. */
export function centroDe(g: GraphData, id: string): Punto | undefined {
  const c = cajasDe(g).get(id);
  return c ? centro(c) : undefined;
}
