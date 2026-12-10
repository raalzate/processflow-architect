/**
 * @fileOverview Lo que ve una persona y la medida del producto no cuenta (PURO). #835.
 *
 * `medirLegibilidad` nació para el gate del ruteo y por eso es conservadora:
 * dos relaciones que comparten una caja «se tocan por definición» y no suman
 * cruce. Para el agente de disposición esa ceguera fue cara: con un nodo central
 * casi todas las relaciones comparten extremo, se cruzaban lejos de él y el
 * agente reportaba «cruces 25→6» sobre un lienzo que seguía enredado. Tampoco
 * veía lo que más se nota a ojo: líneas que cruzan todo el lienzo porque una
 * caja quedó lejos de lo que conecta, tramos que corren pegados al borde de un
 * grupo y líneas que atraviesan un grupo ajeno.
 *
 * Esto suma esos términos SÓLO al costo del agente: el del producto (y sus
 * umbrales en el gate) no cambia.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import { cajas, seCortan, trazos, type Caja, type Punto, type Relacion } from "./geometria";

export interface Perceptual {
  /** Pares de relaciones que comparten una caja y se cortan LEJOS de ella. */
  crucesEnExtremo: number;
  /** Relaciones que atraviesan un grupo que no contiene a ninguno de sus extremos. */
  atraviesaGrupo: number;
  /** Relaciones con un tramo largo corriendo pegado al borde de un grupo. */
  porBorde: number;
  /** Largo total de las relaciones, en anchos de caja (el ojo sigue cada línea). */
  largo: number;
  /**
   * Quiebres de más: una escalonada se lee con dos (sale, gira, llega); cada
   * vuelta extra es una serpiente que el ojo tiene que seguir.
   */
  quiebresDeMas: number;
  /**
   * Cajas CASI alineadas con una vecina de su grupo (o, sueltas, con otra
   * suelta): lado a lado pero no a la misma altura, o una sobre otra pero no
   * centradas. El ojo lee la grilla: la que cae entre dos filas parece un error
   * aunque no se encime con nada.
   */
  desalineadas: number;
  /**
   * Pares de grupos que se pisan. En el lienzo los grupos no se anidan: dos que
   * se tocan se leen como uno metido en el otro y se tapan los títulos.
   */
  gruposEncimados: number;
  /**
   * Cajas que el lienzo le asignaría a otro grupo: pertenece el que más la
   * cubre (≥50 %, `containment.ts`). Que quede «dentro» del suyo no alcanza si
   * otro se le encimó.
   */
  robadas: number;
  /** Grupos con la franja del título pisada por algo que no es suyo. */
  titulosTapados: number;
}

/** Diferencia de centros por debajo de la cual dos cajas están en la misma fila o columna. */
const ALINEADAS = 4;

/** A menos de esto de la caja común, el corte se lee como «salen del mismo lado». */
const RADIO_EXTREMO = 24;
/**
 * Un tramo a menos de esto de un borde se lee como parte del borde. Por FUERA
 * del grupo vale poco: el pasillo entre dos grupos mide ~60 px y una línea por
 * su centro queda a ~30 de cada uno, que se lee bien. Por DENTRO, el margen
 * entre la última fila y el borde no es un pasillo: una línea ahí se confunde
 * con el contorno del grupo.
 */
const PEGADO_POR_FUERA = 16;
const PEGADO_POR_DENTRO = 34;
/** Tramos más cortos que esto junto a un borde son la entrada o salida del grupo. */
const TRAMO_POR_BORDE = 40;
/** La regla del lienzo para adoptar una caja (`containment.ts`, MIN_COBERTURA). */
const COBERTURA = 0.5;
/** La franja del título de un grupo: alto y ancho que ocupa el rótulo. */
const TITULO_ALTO = 28;
const TITULO_ANCHO = 320;

/** Margen hacia adentro: rozar el borde de un grupo al pasar no es atravesarlo. */
const MARGEN_GRUPO = 12;

/** Punto de corte propio de dos segmentos (sin contar extremos). */
function corte([a, b]: [Punto, Punto], [c, d]: [Punto, Punto]): Punto | null {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? { x: a.x + t * rx, y: a.y + t * ry } : null;
}

const cerca = (p: Punto, c: Caja, r: number) =>
  p.x > c.x - r && p.x < c.x + c.width + r && p.y > c.y - r && p.y < c.y + c.height + r;

/** ¿El segmento entra al interior del rectángulo (recortado por `m` hacia adentro)? */
function entra([a, b]: [Punto, Punto], c: Caja, m: number): boolean {
  const x0 = c.x + m, y0 = c.y + m, x1 = c.x + c.width - m, y1 = c.y + c.height - m;
  if (x1 <= x0 || y1 <= y0) return false;
  // Liang–Barsky: el segmento recortado contra el rectángulo, ¿queda algo?
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 >= t1) return false;
  }
  return t1 - t0 > 1e-6;
}

/** ¿Tramo horizontal o vertical que corre pegado a un borde del grupo? */
function pegado([a, b]: [Punto, Punto], c: Caja): boolean {
  const solape = (p0: number, p1: number, q0: number, q1: number) =>
    Math.min(Math.max(p0, p1), q1) - Math.max(Math.min(p0, p1), q0);
  /** ¿`v` corre pegado al borde que va de `lo` a `hi` (lo = borde de menor coordenada)? */
  const cerca = (v: number, lo: number, hi: number) =>
    (v >= lo ? v - lo < PEGADO_POR_DENTRO : lo - v < PEGADO_POR_FUERA) ||
    (v <= hi ? hi - v < PEGADO_POR_DENTRO : v - hi < PEGADO_POR_FUERA);
  if (Math.abs(a.y - b.y) < 1)
    return cerca(a.y, c.y, c.y + c.height) && solape(a.x, b.x, c.x, c.x + c.width) > TRAMO_POR_BORDE;
  if (Math.abs(a.x - b.x) < 1)
    return cerca(a.x, c.x, c.x + c.width) && solape(a.y, b.y, c.y, c.y + c.height) > TRAMO_POR_BORDE;
  return false;
}

/**
 * Pares de relaciones que se cruzan A LA VISTA: las que no comparten caja y se
 * cortan, y las que comparten una pero se cortan lejos de ella.
 */
export function crucesVisibles(m: DiagramModel): { a: Relacion; b: Relacion; enExtremo: boolean }[] {
  const porId = new Map(cajas(m).map((c) => [c.id, c]));
  const ts = [...trazos(m).values()];
  const out: { a: Relacion; b: Relacion; enExtremo: boolean }[] = [];
  for (let i = 0; i < ts.length; i++)
    for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i].rel, b = ts[j].rel;
      const comunes = [a.fuente, a.destino].filter((x) => x === b.fuente || x === b.destino);
      const cruzan = comunes.length
        ? ts[i].segs.some((s) =>
            ts[j].segs.some((t) => {
              const p = corte(s, t);
              return p !== null && !comunes.some((id) => cerca(p, porId.get(id)!, RADIO_EXTREMO));
            })
          )
        : ts[i].segs.some((s) => ts[j].segs.some((t) => seCortan(s, t)));
      if (cruzan) out.push({ a, b, enExtremo: comunes.length > 0 });
    }
  return out;
}

export function percibir(m: DiagramModel): Perceptual {
  const cs = cajas(m);
  const porId = new Map(cs.map((c) => [c.id, c]));
  const grupos = cs.filter((c) => c.esContenedor);
  const hojas = cs.filter((c) => !c.esContenedor);
  const ancho = hojas.length ? hojas.reduce((s, c) => s + c.width, 0) / hojas.length : 100;

  /** El nodo y todos los grupos que lo envuelven. */
  const linaje = (id: string): Set<string> => {
    const out = new Set<string>([id]);
    for (let c = porId.get(id)?.container; c && !out.has(c); c = porId.get(c)?.container) out.add(c);
    return out;
  };

  const ts = [...trazos(m).values()];
  let crucesEnExtremo = 0, atraviesaGrupo = 0, porBorde = 0, largo = 0, quiebresDeMas = 0;

  // Sin extremo común, el cruce ya lo cuenta la medida del producto.
  crucesEnExtremo = crucesVisibles(m).filter((c) => c.enExtremo).length;

  for (const { rel, segs } of ts) {
    const propios = new Set([...linaje(rel.fuente), ...linaje(rel.destino)]);
    const ajenos = grupos.filter((g) => !propios.has(g.id));
    if (ajenos.some((g) => segs.some((s) => entra(s, g, MARGEN_GRUPO)))) atraviesaGrupo++;
    if (grupos.some((g) => segs.some((s) => pegado(s, g)))) porBorde++;
    for (const [p, q] of segs) largo += Math.hypot(q.x - p.x, q.y - p.y);
    quiebresDeMas += Math.max(0, segs.length - 3);
  }

  let desalineadas = 0;
  for (const c of hojas) {
    const pares = hojas.filter((o) => o !== c && o.container === c.container);
    const p = { x: c.x + c.width / 2, y: c.y + c.height / 2 };
    // Casi alineada: una vecina al lado (se solapan en alto) pero no a la misma
    // altura, o encima/debajo (se solapan en ancho) pero no centrada. Sola en
    // su fila o columna no es error: es la grilla con un hueco.
    const casi = pares.some((o) => {
      const dx = Math.abs(o.x + o.width / 2 - p.x), dy = Math.abs(o.y + o.height / 2 - p.y);
      const alLado = dy < (c.height + o.height) / 2 && dx >= (c.width + o.width) / 2;
      const encima = dx < (c.width + o.width) / 2 && dy >= (c.height + o.height) / 2;
      return (alLado && dy >= ALINEADAS) || (encima && dx >= ALINEADAS);
    });
    if (casi) desalineadas++;
  }

  let gruposEncimados = 0;
  for (let i = 0; i < grupos.length; i++)
    for (let j = i + 1; j < grupos.length; j++) {
      const [a, b] = [grupos[i], grupos[j]];
      // Un anidamiento declarado en el modelo no es un descuido.
      if (a.container === b.id || b.container === a.id) continue;
      if (area(a, b) > 0) gruposEncimados++;
    }

  let robadas = 0;
  for (const c of hojas) {
    let duena: Caja | undefined;
    let mejor = 0;
    for (const g of grupos) {
      const s = area(c, g);
      if (s < COBERTURA * c.width * c.height) continue;
      if (s > mejor || (s === mejor && duena && g.width * g.height < duena.width * duena.height)) {
        duena = g;
        mejor = s;
      }
    }
    if ((duena?.id ?? undefined) !== (c.container && porId.get(c.container)?.esContenedor ? c.container : undefined)) robadas++;
  }

  let titulosTapados = 0;
  for (const g of grupos) {
    const franja = { x: g.x, y: g.y, width: Math.min(g.width, TITULO_ANCHO), height: TITULO_ALTO };
    const propios = (o: Caja) => linaje(o.id).has(g.id);
    if (cs.some((o) => o.id !== g.id && !propios(o) && !linaje(g.id).has(o.id) && area(franja, o) > 0)) titulosTapados++;
  }

  return {
    crucesEnExtremo,
    atraviesaGrupo,
    porBorde,
    largo: largo / ancho,
    quiebresDeMas,
    desalineadas,
    gruposEncimados,
    robadas,
    titulosTapados,
  };
}

/** Área de la intersección de dos rectángulos; 0 si no se tocan. */
function area(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
