/**
 * @fileOverview El agente de DISPOSICIÓN (PURO). Feature 031 · #826.
 *
 * «Mejorá las líneas» no se resuelve con una sola receta: ninguna disposición
 * gana en todo (la radial cruza menos pero encima cajas; la escalonada baja
 * cruces pero pasa más líneas sobre cajas). Esto trabaja como una persona que
 * diseña el diagrama:
 *
 *  1. formula HIPÓTESIS — cada disposición del registro, el orden de grupos que
 *     sugirió la IA, el trazo de las relaciones y movimientos locales de las
 *     cajas que más cruces provocan;
 *  2. MIDE cada una con lo que ve una persona: la medida del producto
 *     (`medir`) más lo que ésta no cuenta (`percibir`, #835: cruces junto a un
 *     nodo central, líneas largas, por el borde o a través de un grupo ajeno);
 *  3. la CIERRA con una decisión y su motivo, y adopta sólo lo que baja el costo.
 *
 * Nada sale de una notación concreta: las disposiciones vienen del registro y
 * los movimientos de la geometría (P6). Si nada mejora, la vista no cambia.
 */
import type { DiagramModel } from "../../mcp/diagram-builder";
import { relayoutConMedida, reorderLanesConMedida } from "../../mcp/diagram-builder";
import { isContainerType } from "../../mcp/catalog";
import { LAYOUT_STRATEGIES, type LayoutStrategy } from "../../mcp/layout-presets";
import type { AgentTarget } from "../../mcp/agent-presence";
import type { NotationId } from "../../notations";
import { disponerLegible, esGeometriaManual } from "../legible";
import { cajasDelModelo, idDeRelacion, relacionesDelModelo } from "../modelo";
import { rutarRelaciones } from "../routing";
import { cajas, centro, interseccion, medir, rutasDe, seCortan, segmentoPisaCaja, trazos, type Caja } from "./geometria";
import { bandas, moverBanda } from "./bandas";
import { compactar } from "./compactar";
import { conTamanos } from "./ordenar";
import { percibir } from "./perceptual";
import type { Propuesta } from "./revision";

export interface MedidaCorta {
  /** Los que ve una persona: también los de dos relaciones que comparten caja. */
  cruces: number;
  sobreCaja: number;
  encimadas: number;
  fuera: number;
  /** Puntas de flecha que comparten el mismo punto de una caja. */
  puntas: number;
  etiquetasTapadas: number;
  /** Relaciones que atraviesan un grupo ajeno (#835). */
  grupoAjeno: number;
  /** Relaciones que corren pegadas al borde de un grupo (#835). */
  porBorde: number;
  /** Largo total de las líneas, en anchos de caja (#835). */
  largo: number;
  /** Vueltas de más en líneas escalonadas (#835). */
  quiebres: number;
  /** Cajas fuera de la grilla de su grupo (#835). */
  desalineadas: number;
  /** Pares de grupos que se pisan (#841). */
  gruposEncimados: number;
  /** Cajas que el lienzo le daría a otro grupo (#841). */
  robadas: number;
  /** Títulos de grupo tapados (#841). */
  titulosTapados: number;
  coste: number;
}

export interface Hipotesis {
  tipo: "disposicion" | "orden" | "trazo" | "mover" | "simulacion";
  descripcion: string;
  medida: MedidaCorta;
  decision: "adoptada" | "descartada";
  motivo: string;
}

export interface Diseno {
  model: DiagramModel;
  antes: MedidaCorta;
  despues: MedidaCorta;
  hipotesis: Hipotesis[];
  paradas: AgentTarget[];
  /**
   * El camino que se ve en el lienzo (#833): la geometría tras cada decisión
   * adoptada, con la parada del cursor que la explica. La última es `model`.
   */
  etapas: Etapa[];
  mejoro: boolean;
}

export interface Etapa {
  model: DiagramModel;
  parada: AgentTarget;
}

export interface DisenoOpts {
  /** Orden de grupos sugerido (la `AiTask` de «Sugerir con IA»). */
  laneOrder?: string[];
  /**
   * Movimientos que propuso el modelo al revisar el lienzo (`revision.ts`).
   * Cada uno es una hipótesis más: se mide y se adopta sólo si mejora.
   */
  propuestas?: Propuesta[];
  /** Ronda de «Seguir mejorando»: más profundidad = más movimientos locales. */
  profundidad?: number;
  /**
   * Techo de tiempo de las simulaciones (se reparte entre ellas), contado desde
   * que empiezan los movimientos.
   * Las disposiciones globales y el trazo son pocas y siempre corren: si el
   * reloj fuera uno solo, una máquina lenta las gastaría todas y no quedaría
   * nada para mover cajas —el resultado dependería del equipo—.
   */
  presupuestoMs?: number;
  ahora?: () => number;
}

const MAX_PARADAS = 8;
/**
 * Tope de movimientos locales por ronda de profundidad. La búsqueda corre hasta
 * que ninguna caja mejora (dos pasadas) o se acaba el tiempo; el tope sólo
 * existe para que el resultado no dependa de la máquina en un diagrama enorme.
 */
const MOVIMIENTOS_POR_RONDA = 40;
/** Tiempo total del diseño por ronda; se reparte entre las simulaciones. */
export const PRESUPUESTO_MS = 6000;
/** Una mejora menor que esto es ruido de la medida, no una decisión. */
const EPSILON = 0.05;

type Nodo = DiagramModel["nodes"][number];

/**
 * Pesos de lo que `medir` no ve (#835). Un cruce junto a un nodo central pesa
 * como cualquier cruce: es una X igual. Atravesar un grupo ajeno o correr por
 * su borde confunde a qué grupo pertenece la línea: medio cruce. El largo pesa
 * poco por ancho de caja, pero sumado decide dónde va una caja suelta: acercarla
 * 10 anchos a lo que conecta vale casi un cruce.
 */
const PESO_GRUPO_AJENO = 0.5;
const PESO_BORDE = 0.5;
const PESO_LARGO = 0.08;
/**
 * El producto pesa la línea sobre una caja 0,6 para no sacrificar cruces en el
 * ruteo; a ojo tapa el texto de la caja y molesta como un cruce. El agente la
 * completa a 1.
 */
const PESO_SOBRE_CAJA_EXTRA = 0.4;
/** Cada vuelta de más en una línea escalonada: tres serpientes valen un cruce. */
const PESO_QUIEBRE = 0.3;
/** Una caja fuera de la grilla se lee como un descuido: pesa como un cruce. */
const PESO_DESALINEADA = 1;
/**
 * Lo que rompe el dibujo, no sólo lo enreda (#841): un grupo encima de otro
 * pesa como dos cajas encimadas —tapa todo lo que tiene debajo—; una caja que
 * el lienzo le daría a otro grupo cambia el modelo, como sacarla del suyo; un
 * título tapado se lee mal, como un cruce. Con pesos menores el agente cambió
 * cuatro grupos encimados por 24 cruces menos.
 */
const PESO_GRUPOS_ENCIMADOS = 6;
const PESO_ROBADA = 2;
const PESO_TITULO = 1;

export const corta = (m: DiagramModel): MedidaCorta => {
  const x = medir(m);
  const p = percibir(m);
  return {
    cruces: x.cruces + p.crucesEnExtremo,
    sobreCaja: x.sobreCaja,
    encimadas: x.encimadas,
    fuera: x.fuera,
    puntas: x.anclajesCompartidos,
    etiquetasTapadas: x.etiquetasTapadas,
    grupoAjeno: p.atraviesaGrupo,
    porBorde: p.porBorde,
    largo: Math.round(p.largo),
    quiebres: p.quiebresDeMas,
    desalineadas: p.desalineadas,
    gruposEncimados: p.gruposEncimados,
    robadas: p.robadas,
    titulosTapados: p.titulosTapados,
    coste:
      x.coste +
      p.crucesEnExtremo +
      PESO_SOBRE_CAJA_EXTRA * x.sobreCaja +
      PESO_QUIEBRE * p.quiebresDeMas +
      PESO_DESALINEADA * p.desalineadas +
      PESO_GRUPOS_ENCIMADOS * p.gruposEncimados +
      PESO_ROBADA * p.robadas +
      PESO_TITULO * p.titulosTapados +
      PESO_GRUPO_AJENO * p.atraviesaGrupo + PESO_BORDE * p.porBorde + PESO_LARGO * p.largo,
  };
};

/** «cruces 25→9 · sobre cajas 4→5», sólo con lo que cambió. */
export function compararMedidas(a: MedidaCorta, b: MedidaCorta): string {
  const partes = [
    ["cruces", a.cruces, b.cruces],
    ["líneas sobre cajas", a.sobreCaja, b.sobreCaja],
    ["cajas encimadas", a.encimadas, b.encimadas],
    ["cajas fuera de su contenedor", a.fuera, b.fuera],
    ["puntas encimadas", a.puntas, b.puntas],
    ["etiquetas tapadas", a.etiquetasTapadas, b.etiquetasTapadas],
    ["líneas que cruzan otro grupo", a.grupoAjeno, b.grupoAjeno],
    ["líneas por el borde de un grupo", a.porBorde, b.porBorde],
    ["largo de las líneas", a.largo, b.largo],
    ["vueltas de más", a.quiebres, b.quiebres],
    ["cajas desalineadas", a.desalineadas, b.desalineadas],
    ["grupos encimados", a.gruposEncimados, b.gruposEncimados],
    ["cajas que cambiarían de grupo", a.robadas, b.robadas],
    ["títulos de grupo tapados", a.titulosTapados, b.titulosTapados],
  ] as const;
  const cambios = partes.filter(([, x, y]) => x !== y).map(([n, x, y]) => `${n} ${x}→${y}`);
  if (cambios.length) return cambios.join(" · ");
  // Lo que cambió no se ve en enteros (unos decimales de largo): el costo sí.
  return a.coste !== b.coste ? `costo ${a.coste.toFixed(1)}→${b.coste.toFixed(1)}` : `cruces ${a.cruces}, sin cambios`;
}

/** Por qué una hipótesis no sirve, en palabras de quien mira el lienzo. */
function porQueNo(h: MedidaCorta, mejor: MedidaCorta): string {
  if (h.gruposEncimados > mejor.gruposEncimados) return `encima ${h.gruposEncimados} par(es) de grupos`;
  if (h.robadas > mejor.robadas) return `${h.robadas} caja(s) quedarían en otro grupo`;
  if (h.encimadas > mejor.encimadas) return `encima ${h.encimadas} caja(s)`;
  if (h.fuera > mejor.fuera) return `saca ${h.fuera} caja(s) de su contenedor`;
  if (h.cruces > mejor.cruces) return `más cruces (${h.cruces} contra ${mejor.cruces})`;
  if (h.sobreCaja > mejor.sobreCaja) return `más líneas sobre cajas (${h.sobreCaja} contra ${mejor.sobreCaja})`;
  if (h.grupoAjeno > mejor.grupoAjeno) return `más líneas cruzando otro grupo (${h.grupoAjeno} contra ${mejor.grupoAjeno})`;
  if (h.largo > mejor.largo) return `líneas más largas (${h.largo} contra ${mejor.largo})`;
  return `no baja el costo (${h.coste.toFixed(1)} contra ${mejor.coste.toFixed(1)})`;
}

const hoja = (n: Nodo) => !isContainerType(n.tipo_elemento);

/**
 * Cruces en los que participa cada caja: la que más tiene es la que una
 * persona movería primero.
 */
function crucesPorCaja(m: DiagramModel): Map<string, number> {
  const ts = [...trazos(m).values()];
  const cuenta = new Map<string, number>();
  const suma = (id: string) => cuenta.set(id, (cuenta.get(id) ?? 0) + 1);
  for (let i = 0; i < ts.length; i++)
    for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i].rel, b = ts[j].rel;
      // Dos relaciones que comparten un extremo se tocan ahí: eso no es un cruce.
      if (a.fuente === b.fuente || a.fuente === b.destino || a.destino === b.fuente || a.destino === b.destino) continue;
      if (ts[i].segs.some((s) => ts[j].segs.some((t) => seCortan(s, t)))) {
        suma(a.fuente); suma(a.destino); suma(b.fuente); suma(b.destino);
      }
    }
  return cuenta;
}

/**
 * Tensión de cada caja: los cruces en los que participa más el largo de sus
 * líneas. Es lo que una persona mira para decidir qué mover primero: la caja
 * enredada o la que quedó lejos de todo lo que conecta (#835).
 */
function tensionPorCaja(m: DiagramModel): Map<string, number> {
  const t = crucesPorCaja(m);
  const hojas = cajas(m).filter((c) => !c.esContenedor);
  const ancho = hojas.length ? hojas.reduce((s, c) => s + c.width, 0) / hojas.length : 100;
  for (const { rel, segs } of trazos(m).values()) {
    const largo = segs.reduce((s, [a, b]) => s + Math.hypot(b.x - a.x, b.y - a.y), 0) / ancho;
    // Para ELEGIR qué mover, el largo pesa más que en el costo: una caja a seis
    // anchos de su única vecina salta a la vista aunque no cruce nada.
    for (const id of [rel.fuente, rel.destino]) t.set(id, (t.get(id) ?? 0) + 0.25 * largo);
  }
  return t;
}

/** Separación entre una caja reubicada y lo que la rodea. */
const HOLGURA = 40;
/** Espacio que deja el título de un grupo arriba de sus cajas. */
const CABECERA = 44;

/** Mueve una caja a otro lugar (esquina superior izquierda) y suelta sus quiebres. */
function reubicar(m: DiagramModel, n: Nodo, p: { x: number; y: number }): DiagramModel {
  const nodes = m.nodes.map((x) => (x.id === n.id ? { ...x, x: Math.round(p.x), y: Math.round(p.y) } : x));
  return { ...m, nodes, edges: soltarRutas(m, new Set([n.id])) };
}

/**
 * Huecos donde la caja cabe sin encimarse con nada. Dentro de su grupo: la
 * grilla de sus hermanas (mismas columnas y filas, para que quede alineada).
 * Suelta: a cada lado de lo que conecta —o del grupo que lo envuelve—, a la
 * altura de la caja vecina, que es donde una persona la pondría.
 */
function huecos(m: DiagramModel, n: Nodo): { x: number; y: number }[] {
  const cs = cajas(m);
  const porId = new Map(cs.map((c) => [c.id, c]));
  const yo = porId.get(n.id);
  if (!yo) return [];
  const w = yo.width, h = yo.height;
  const libre = (x: number, y: number, obstaculos: Caja[]) =>
    obstaculos.every((o) => interseccion({ id: "", x, y, width: w, height: h }, o, HOLGURA / 2) === 0);
  const out: { x: number; y: number }[] = [];
  const sumar = (x: number, y: number, obstaculos: Caja[]) => {
    if (Math.abs(x - yo.x) < 1 && Math.abs(y - yo.y) < 1) return;
    if (out.some((p) => Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1)) return;
    if (libre(x, y, obstaculos)) out.push({ x, y });
  };

  if (yo.container) {
    const g = porId.get(yo.container);
    if (!g) return [];
    const hermanas = cs.filter((c) => c.id !== yo.id && c.container === yo.container);
    const x0 = g.x + HOLGURA / 2, x1 = g.x + g.width - HOLGURA / 2 - w;
    const y0 = g.y + CABECERA, y1 = g.y + g.height - HOLGURA / 2 - h;
    // Columnas y filas de las hermanas más una grilla del grupo: libertad para
    // encontrar lugar; la medida cobra la caja que quede desalineada.
    const paso = (a: number, b: number, d: number) => {
      const v: number[] = [];
      for (let k = a; k <= b; k += d) v.push(k);
      return v;
    };
    const xs = new Set([...hermanas.map((c) => c.x), ...paso(x0, x1, w + HOLGURA)].filter((x) => x >= x0 && x <= x1));
    const ys = new Set([...hermanas.map((c) => c.y), ...paso(y0, y1, h + HOLGURA)].filter((y) => y >= y0 && y <= y1));
    for (const x of xs) for (const y of ys) sumar(x, y, hermanas);
    return out;
  }

  // Suelta: junto a cada vecina, por fuera del grupo de primer nivel que la envuelve.
  const raizDe = (id: string): Caja => {
    let c = porId.get(id)!;
    while (c.container && porId.get(c.container)) c = porId.get(c.container)!;
    return c;
  };
  const otras = cs.filter((c) => c.id !== yo.id);
  const vecinas = new Set(m.edges.flatMap((e) => (e.fuente === n.id ? [e.destino] : e.destino === n.id ? [e.fuente] : [])));
  for (const id of vecinas) {
    const v = porId.get(id);
    if (!v) continue;
    const a = raizDe(id);
    const cy = v.y + v.height / 2 - h / 2, cx = v.x + v.width / 2 - w / 2;
    sumar(a.x - HOLGURA - w, cy, otras);
    sumar(a.x + a.width + HOLGURA, cy, otras);
    sumar(cx, a.y - HOLGURA - h, otras);
    sumar(cx, a.y + a.height + HOLGURA, otras);
  }
  return out;
}

/** Hermanas de `v` que pisa la recta entre `x` y `v`: las que la tapan. */
function pisadasHacia(m: DiagramModel, x: Nodo, v: Nodo): Nodo[] {
  if (!v.container) return [];
  const cs = new Map(cajas(m).map((c) => [c.id, c]));
  const a = cs.get(x.id), b = cs.get(v.id);
  if (!a || !b) return [];
  const seg: [{ x: number; y: number }, { x: number; y: number }] = [centro(a), centro(b)];
  return m.nodes.filter((n) => {
    if (n.id === v.id || n.id === x.id || n.container !== v.container || !hoja(n)) return false;
    const c = cs.get(n.id);
    return !!c && segmentoPisaCaja(seg, c);
  });
}

/** La vecina más cercana de una caja: la que nombra el informe («junto a …»). */
function vecinaCercana(m: DiagramModel, n: Nodo): Nodo | undefined {
  const porId = new Map(m.nodes.map((x) => [x.id, x]));
  const yo = porId.get(n.id)!;
  const ids = m.edges.flatMap((e) => (e.fuente === n.id ? [e.destino] : e.destino === n.id ? [e.fuente] : []));
  const d = (x: Nodo) => Math.hypot(x.x! - yo.x!, x.y! - yo.y!);
  return ids.map((id) => porId.get(id)).filter((x): x is Nodo => !!x && typeof x.x === "number").sort((a, b) => d(a) - d(b))[0];
}

/**
 * Intercambia el lugar de dos cajas (centro por centro). Los quiebres de las
 * relaciones que las tocan quedan viejos: se sueltan y la relación vuelve a su
 * trazo natural; el enrutado legible los recalcula después.
 */
function intercambiar(m: DiagramModel, a: Nodo, b: Nodo): DiagramModel {
  const ca = { x: a.x! + a.width! / 2, y: a.y! + a.height! / 2 };
  const cb = { x: b.x! + b.width! / 2, y: b.y! + b.height! / 2 };
  const nodes = m.nodes.map((n) =>
    n.id === a.id
      ? { ...n, x: Math.round(cb.x - a.width! / 2), y: Math.round(cb.y - a.height! / 2) }
      : n.id === b.id
        ? { ...n, x: Math.round(ca.x - b.width! / 2), y: Math.round(ca.y - b.height! / 2) }
        : n
  );
  return { ...m, nodes, edges: soltarRutas(m, new Set([a.id, b.id])) };
}

/** Suelta los quiebres viejos de las relaciones que tocan lo que se movió. */
function soltarRutas(m: DiagramModel, movidos: Set<string>): DiagramModel["edges"] {
  return m.edges.map((e) => {
    if (!movidos.has(e.fuente) && !movidos.has(e.destino)) return e;
    const { midpoints, midpoint, sourceAnchor, targetAnchor, geometriaAuto, ...resto } = e as typeof e & Record<string, unknown>;
    void midpoints; void midpoint; void sourceAnchor; void targetAnchor;
    // El trazo que eligió el humano se respeta; el automático vuelve al natural.
    if (geometriaAuto) delete (resto as Record<string, unknown>).routing;
    return resto as typeof e;
  });
}

/** Los nodos que viven dentro de un contenedor, a cualquier profundidad. */
function contenido(m: DiagramModel, contenedor: Nodo): Set<string> {
  const ids = new Set<string>([contenedor.id]);
  const nombres = new Set<string>([contenedor.nombre]);
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const n of m.nodes)
      if (n.container && nombres.has(n.container) && !ids.has(n.id)) {
        ids.add(n.id);
        nombres.add(n.nombre);
        cambio = true;
      }
  }
  return ids;
}

/** Intercambia dos grupos enteros: cada uno va a la esquina donde estaba el otro. */
function intercambiarGrupos(m: DiagramModel, a: Nodo, b: Nodo): DiagramModel {
  const idsA = contenido(m, a), idsB = contenido(m, b);
  const dxA = b.x! - a.x!, dyA = b.y! - a.y!;
  const nodes = m.nodes.map((n) =>
    idsA.has(n.id) && typeof n.x === "number"
      ? { ...n, x: n.x + dxA, y: n.y! + dyA }
      : idsB.has(n.id) && typeof n.x === "number"
        ? { ...n, x: n.x - dxA, y: n.y! - dyA }
        : n
  );
  return { ...m, nodes, edges: soltarRutas(m, new Set([...idsA, ...idsB])) };
}

/** El grupo de primer nivel de cada nodo (o `undefined` si está suelto). */
function raices(m: DiagramModel): Map<string, string | undefined> {
  const porNombre = new Map(m.nodes.map((n) => [n.nombre, n]));
  const out = new Map<string, string | undefined>();
  for (const n of m.nodes) {
    let actual = n.container;
    const vistos = new Set<string>();
    while (actual && porNombre.get(actual)?.container && !vistos.has(actual)) {
      vistos.add(actual);
      actual = porNombre.get(actual)!.container;
    }
    out.set(n.id, actual);
  }
  return out;
}

/**
 * Más decisiones que paradas: se conservan las primeras y la ÚLTIMA, que es el
 * resultado; las del medio se saltan (el lienzo igual termina donde debe).
 */
function recortar(etapas: Etapa[]): Etapa[] {
  if (etapas.length <= MAX_PARADAS) return etapas;
  return [...etapas.slice(0, MAX_PARADAS - 1), etapas[etapas.length - 1]];
}

/** El centro del dibujo: donde mira quien evalúa el diagrama entero. */
function centroDe(m: DiagramModel): { x: number; y: number } {
  const cs = cajas(m);
  const n = Math.max(cs.length, 1);
  return {
    x: Math.round(cs.reduce((s, c) => s + centro(c).x, 0) / n),
    y: Math.round(cs.reduce((s, c) => s + centro(c).y, 0) / n),
  };
}

/** Caja con geometría completa: las que todavía no se dibujaron no se mueven. */
const ubicada = (n: Nodo) => typeof n.x === "number" && typeof n.y === "number" && !!n.width && !!n.height;

/** Un candidato de arranque: una disposición global ya medida. */
interface Arranque {
  descripcion: string;
  model: DiagramModel;
  medida: MedidaCorta;
}

/** Lo que deja una simulación: su resultado y el camino que lo explica. */
interface Simulacion {
  nombre: string;
  model: DiagramModel;
  medida: MedidaCorta;
  hipotesis: Hipotesis[];
  etapas: Etapa[];
}

/**
 * Fase global: cada disposición del registro (y el orden de grupos sugerido)
 * aplicada al lienzo entero, medida. Devuelve las hipótesis cerradas contra el
 * lienzo de partida y los arranques ordenados del mejor al peor.
 */
function disposicionesGlobales(
  m0: DiagramModel,
  notation: NotationId,
  opts: DisenoOpts,
  antes: MedidaCorta
): { hipotesis: Hipotesis[]; arranques: Arranque[] } {
  const hipotesis: Hipotesis[] = [];
  const arranques: Arranque[] = [];
  let mejor = antes;
  const probar = (tipo: Hipotesis["tipo"], descripcion: string, model: DiagramModel) => {
    const medida = corta(model);
    const adopta = medida.coste < mejor.coste - EPSILON;
    hipotesis.push({
      tipo,
      descripcion,
      medida,
      decision: adopta ? "adoptada" : "descartada",
      motivo: adopta ? compararMedidas(mejor, medida) : porQueNo(medida, mejor),
    });
    if (adopta) mejor = medida;
    arranques.push({ descripcion, model, medida });
  };
  const estrategias = Object.keys(LAYOUT_STRATEGIES) as LayoutStrategy[];
  for (const s of estrategias)
    probar("disposicion", `disposición «${LAYOUT_STRATEGIES[s].label}»`, conTamanos(relayoutConMedida(m0, { strategy: s, ahora: () => 0 }).model, notation));
  if (opts.laneOrder?.length) {
    const ganadora = arranques.filter((a) => a.medida.coste < antes.coste - EPSILON).sort((a, b) => a.medida.coste - b.medida.coste)[0];
    const base = (ganadora?.model.meta.layout?.strategy as LayoutStrategy | undefined) ?? undefined;
    const r = conTamanos(reorderLanesConMedida(m0, opts.laneOrder, { strategy: base, ahora: () => 0 }).model, notation);
    probar("orden", `orden de grupos sugerido: ${opts.laneOrder.join(" → ")}`, r);
  }
  return { hipotesis, arranques: arranques.sort((a, b) => a.medida.coste - b.medida.coste) };
}

/**
 * El agente de disposición. Corre VARIAS SIMULACIONES desde puntos de partida
 * distintos —la mejor disposición global, la misma con las propuestas de la
 * revisión del modelo, la segunda mejor disposición— y se queda con la que
 * termina mejor. Una búsqueda local es codiciosa: una decisión temprana que
 * mejora un poco puede encerrarla en un resultado peor; probar varios caminos
 * es lo que hace una persona cuando duda entre dos arreglos (#835).
 */
export function disenarDisposicion(m0: DiagramModel, notation: NotationId, opts: DisenoOpts = {}): Diseno {
  const profundidad = Math.max(1, opts.profundidad ?? 1);
  const antes = corta(m0);
  const hipotesis: Hipotesis[] = [];

  // 1 · Disposiciones globales. Rehacer todo el lienzo sólo vale en la primera
  // ronda: «seguir mejorando» parte de lo que ya se aceptó y trabaja local.
  const partida: Arranque = { descripcion: "la disposición actual", model: m0, medida: antes };
  let arranques: Arranque[] = [partida];
  if (profundidad === 1) {
    const g = disposicionesGlobales(m0, notation, opts, antes);
    hipotesis.push(...g.hipotesis);
    const mejores = g.arranques.filter((a) => a.medida.coste < antes.coste - EPSILON);
    // La actual siempre es un arranque: a veces la mejor global sólo mejora en
    // apariencia y moviendo cajas la actual termina mejor.
    arranques = [...mejores.slice(0, 2), partida];
  }

  // 2 · Simulaciones: cada arranque, sin y con las propuestas de la IA.
  const simulaciones: Simulacion[] = [];
  const total = arranques.length * (opts.propuestas?.length ? 2 : 1);
  const porSimulacion = { ...opts, presupuestoMs: (opts.presupuestoMs ?? PRESUPUESTO_MS * profundidad) / total };
  for (const a of arranques) {
    simulaciones.push(simular(a, notation, { ...porSimulacion, propuestas: undefined }, profundidad, `desde ${a.descripcion}`));
    if (opts.propuestas?.length)
      simulaciones.push(simular(a, notation, porSimulacion, profundidad, `desde ${a.descripcion}, con la revisión de la IA`));
  }
  const ganadora = [...simulaciones].sort((a, b) => a.medida.coste - b.medida.coste)[0];
  if (simulaciones.length > 1)
    for (const s of simulaciones)
      hipotesis.push({
        tipo: "simulacion",
        descripcion: `simulación ${s.nombre}`,
        medida: s.medida,
        decision: s === ganadora ? "adoptada" : "descartada",
        motivo: s === ganadora ? `la que mejor termina: ${compararMedidas(antes, s.medida)}` : porQueNo(s.medida, ganadora.medida),
      });
  hipotesis.push(...ganadora.hipotesis);

  const mejoro = ganadora.medida.coste < antes.coste - EPSILON;
  const etapas = recortar(ganadora.etapas);
  return {
    model: mejoro ? ganadora.model : m0,
    antes,
    despues: mejoro ? ganadora.medida : antes,
    hipotesis,
    paradas: mejoro ? etapas.map((e) => e.parada) : [],
    etapas: mejoro ? etapas : [],
    mejoro,
  };
}

/** Una simulación: desde un arranque, grupos, revisión de la IA, cajas y trazo. */
function simular(arranque: Arranque, notation: NotationId, opts: DisenoOpts, profundidad: number, nombre: string): Simulacion {
  void notation;
  const ahora = opts.ahora ?? (() => Date.now());
  const presupuesto = opts.presupuestoMs ?? PRESUPUESTO_MS * profundidad;
  let inicio = ahora();
  const queda = () => ahora() - inicio < presupuesto;
  let mejor = arranque.model;
  let mejorMedida = arranque.medida;
  const hipotesis: Hipotesis[] = [];
  const etapas: Etapa[] = [];
  /** Una decisión adoptada: la parada del cursor y la geometría que dejó. */
  const marcar = (parada: AgentTarget) => etapas.push({ model: mejor, parada });
  if (arranque.descripcion !== "la disposición actual")
    marcar({ pointer: centroDe(mejor), selectedIds: [], note: `parto de ${arranque.descripcion}` });

  /** Mide una hipótesis, la cierra y la adopta si baja el costo. */
  const probar = (tipo: Hipotesis["tipo"], descripcion: string, candidato: DiagramModel): boolean => {
    const medida = corta(candidato);
    const adopta = medida.coste < mejorMedida.coste - EPSILON;
    hipotesis.push({
      tipo,
      descripcion,
      medida,
      decision: adopta ? "adoptada" : "descartada",
      motivo: adopta ? compararMedidas(mejorMedida, medida) : porQueNo(medida, mejorMedida),
    });
    if (adopta) {
      mejor = candidato;
      mejorMedida = medida;
    }
    return adopta;
  };

  inicio = ahora();
  // 1b · Compactar (#841): la disposición de partida deja filas y columnas
  // vacías; quitarlas antes de mover cajas acorta todas las líneas a la vez.
  {
    const previa = mejorMedida;
    const c = compactar(mejor);
    if (probar("mover", "quitar los espacios vacíos", c)) {
      marcar({
        pointer: centroDe(mejor),
        selectedIds: [],
        note: `junté lo que estaba separado por espacios vacíos: ${compararMedidas(previa, mejorMedida)}`,
      });
    }
  }

  // 2 · Grupos: ¿se lee mejor si dos contenedores cambian de lugar? Es lo
  // primero que prueba una persona cuando las líneas largas cruzan el dibujo.
  const grupos = mejor.nodes.filter((n) => !hoja(n) && !n.container && ubicada(n));
  for (let i = 0; i < grupos.length && queda(); i++)
    for (let j = i + 1; j < grupos.length && queda(); j++) {
      const a = mejor.nodes.find((n) => n.id === grupos[i].id)!;
      const b = mejor.nodes.find((n) => n.id === grupos[j].id)!;
      const previa = mejorMedida;
      if (probar("mover", `intercambiar los grupos «${a.nombre}» y «${b.nombre}»`, intercambiarGrupos(mejor, a, b))) {
        marcar({
          pointer: { x: Math.round(b.x! + b.width! / 2), y: Math.round(b.y! + 16) },
          selectedIds: [a.id, b.id],
          anchorId: a.id,
          note: `intercambié «${a.nombre}» con «${b.nombre}»: ${compararMedidas(previa, mejorMedida)}`,
        });
      }
    }

  // 2b · Franjas (#841): llevar una franja entera junto a lo que conecta. Por
  // cada franja se mide cada posición y se queda la mejor; dos pasadas, porque
  // mover una cambia dónde conviene la siguiente.
  for (let pasada = 0; pasada < 2; pasada++) {
    let movio = false;
    for (const b of bandas(mejor)) {
      if (!queda()) break;
      const actual = bandas(mejor);
      const desde = actual.findIndex((x) => x.id === b.id);
      if (desde < 0) continue;
      const opciones = actual
        .map((_, k) => k)
        .filter((k) => k !== desde)
        // Se mide con las líneas ya escalonadas: en recta una franja movida
        // atraviesa las de en medio y pierde contra cualquier lienzo ruteado.
        .map((k) => ({ k, m: disponerLegible(moverBanda(mejor, b.nombre, k), { ahora: opts.ahora ? () => 0 : undefined }).model }))
        .map((o) => ({ ...o, c: corta(o.m).coste }))
        .sort((x, y) => x.c - y.c);
      if (!opciones.length) continue;
      const previa = mejorMedida;
      const { k, m } = opciones[0];
      if (probar("orden", `llevar la franja «${b.nombre}» a la posición ${k + 1}`, m)) {
        movio = true;
        const g = m.nodes.find((x) => x.id === b.id)!;
        marcar({
          pointer: { x: Math.round(g.x! + 40), y: Math.round(g.y! + 14) },
          selectedIds: [b.id],
          anchorId: b.id,
          note: `llevé la franja «${b.nombre}» junto a lo que conecta: ${compararMedidas(previa, mejorMedida)}`,
        });
      }
    }
    if (!movio) break;
  }

  // 3 · La revisión del modelo: «mover X junto a Y». Se prueban los huecos
  // libres más cercanos a Y (y el lugar de las hermanas de X pegadas a Y) y se
  // queda el mejor; la medida decide si la propuesta sirve.
  for (const prop of opts.propuestas ?? []) {
    const x = mejor.nodes.find((n) => n.nombre === prop.mover && hoja(n) && ubicada(n));
    const y = mejor.nodes.find((n) => n.nombre === prop.juntoA && ubicada(n));
    const descripcion = `revisión de la IA: mover «${prop.mover}» junto a «${prop.juntoA}»`;
    if (!x || !y) continue;
    const cy = { x: y.x! + y.width! / 2, y: y.y! + y.height! / 2 };
    const distancia = (n: { x?: number; y?: number; width?: number; height?: number }) =>
      Math.hypot(n.x! + n.width! / 2 - cy.x, n.y! + n.height! / 2 - cy.y);
    const opciones: DiagramModel[] = huecos(mejor, x)
      .map((p) => ({ p, d: Math.hypot(p.x + x.width! / 2 - cy.x, p.y + x.height! / 2 - cy.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
      .map(({ p }) => reubicar(mejor, x, p));
    const vecinasDeY = mejor.nodes
      .filter((n) => n.id !== x.id && n.id !== y.id && hoja(n) && ubicada(n) && n.container === x.container)
      .filter((n) => distancia(n) < 2.5 * Math.max(y.width!, y.height!));
    for (const v of vecinasDeY) opciones.push(intercambiar(mejor, x, v));
    if (!opciones.length) {
      hipotesis.push({ tipo: "mover", descripcion, medida: mejorMedida, decision: "descartada", motivo: `no hay lugar libre junto a «${prop.juntoA}»` });
      continue;
    }
    const mejorOpcion = opciones
      .map((m) => ({ m, coste: corta(m).coste }))
      .sort((a, b) => a.coste - b.coste)[0].m;
    const previa = mejorMedida;
    if (probar("mover", descripcion, mejorOpcion)) {
      const c = mejorOpcion.nodes.find((n) => n.id === x.id)!;
      marcar({
        pointer: { x: Math.round(c.x! + c.width! / 2), y: Math.round(c.y! + c.height! / 2) },
        selectedIds: [x.id, y.id],
        anchorId: x.id,
        note: `la IA propuso mover «${x.nombre}» junto a «${y.nombre}»: ${compararMedidas(previa, mejorMedida)}`,
      });
    }
  }

  // 4 · Movimientos locales: la caja con más tensión (cruces y líneas largas)
  // se prueba en el lugar de cada hermana y en cada hueco libre junto a lo que
  // conecta (#835). Una que no mejora no se vuelve a probar.
  const intentadas = new Set<string>();
  let segundaPasada = false;
  let adoptoEnPasada = false;
  for (let paso = 0; paso < MOVIMIENTOS_POR_RONDA * profundidad && queda(); paso++) {
    const porCaja = tensionPorCaja(mejor);
    const candidata = mejor.nodes
      .filter((n) => hoja(n) && ubicada(n) && !intentadas.has(n.id) && (porCaja.get(n.id) ?? 0) > 0)
      .sort((a, b) => (porCaja.get(b.id) ?? 0) - (porCaja.get(a.id) ?? 0))[0];
    if (!candidata) {
      // Segunda pasada: lo que se movió cambia el lugar ideal de las demás.
      // Sólo una vez y sólo si la primera adoptó algo, para no ciclar.
      if (segundaPasada || !adoptoEnPasada) break;
      segundaPasada = true;
      adoptoEnPasada = false;
      intentadas.clear();
      continue;
    }
    intentadas.add(candidata.id);
    // Primera ronda: hermanas del mismo contenedor. Más profundo, cualquier caja
    // del mismo grupo de primer nivel: es un cambio más grande y se prueba después.
    const raizDe = raices(mejor);
    const mismoLugar = (n: Nodo) =>
      profundidad > 1 ? raizDe.get(n.id) === raizDe.get(candidata.id) : n.container === candidata.container;
    const hermanas = mejor.nodes.filter((n) => n.id !== candidata.id && hoja(n) && ubicada(n) && mismoLugar(n));
    let elegido: { m: DiagramModel; medida: MedidaCorta; texto: string; con?: Nodo } | null = null;
    const considerar = (m: DiagramModel, texto: string, con?: Nodo) => {
      const medida = corta(m);
      if (!elegido || medida.coste < elegido.medida.coste) elegido = { m, medida, texto, con };
    };
    for (const h of hermanas) considerar(intercambiar(mejor, candidata, h), `al lugar de «${h.nombre}»`, h);
    for (const p of huecos(mejor, candidata)) {
      const m = reubicar(mejor, candidata, p);
      const v = vecinaCercana(m, candidata);
      considerar(m, v ? `junto a «${v.nombre}»` : "a un hueco libre", v);
      // Jugada compuesta: si la línea hasta la vecina pisa una hermana de ella,
      // la vecina se acerca al borde cambiando de lugar con esa hermana. Por
      // separado ninguna de las dos mejora; juntas, sí (lo que haría una persona).
      if (v) for (const b of pisadasHacia(m, candidata, v)) considerar(intercambiar(m, v, b), `junto a «${v.nombre}» (y llevo «${v.nombre}» al lugar de «${b.nombre}»)`, v);
    }
    if (!elegido) continue;
    const e = elegido as { m: DiagramModel; medida: MedidaCorta; texto: string; con?: Nodo };
    const previa = mejorMedida;
    if (probar("mover", `mover «${candidata.nombre}» ${e.texto}`, e.m)) {
      adoptoEnPasada = true;
      const c = e.m.nodes.find((n) => n.id === candidata.id)!;
      marcar({
        pointer: { x: Math.round(c.x! + c.width! / 2), y: Math.round(c.y! + c.height! / 2) },
        selectedIds: e.con ? [candidata.id, e.con.id] : [candidata.id],
        anchorId: candidata.id,
        note: `moví «${candidata.nombre}» ${e.texto}: ${compararMedidas(previa, e.medida)}`,
      });
    }
  }

  // 4b · Alinear: la caja que quedó fuera de la grilla de su grupo se lleva al
  // hueco alineado más cercano, como quien endereza un cuadro torcido.
  for (const n of mejor.nodes.filter((x) => hoja(x) && ubicada(x) && x.container)) {
    if (!queda()) break;
    const actual = mejor.nodes.find((x) => x.id === n.id)!;
    const cercanos = huecos(mejor, actual)
      .map((p) => ({ p, d: Math.hypot(p.x - actual.x!, p.y - actual.y!) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .map(({ p }) => reubicar(mejor, actual, p))
      .filter((m) => corta(m).desalineadas < mejorMedida.desalineadas);
    if (!cercanos.length) continue;
    const mejorOpcion = cercanos.map((m) => ({ m, c: corta(m).coste })).sort((a, b) => a.c - b.c)[0].m;
    const previa = mejorMedida;
    if (probar("mover", `alinear «${actual.nombre}» con la grilla de su grupo`, mejorOpcion)) {
      const c = mejorOpcion.nodes.find((x) => x.id === n.id)!;
      marcar({
        pointer: { x: Math.round(c.x! + c.width! / 2), y: Math.round(c.y! + c.height! / 2) },
        selectedIds: [n.id],
        anchorId: n.id,
        note: `alineé «${actual.nombre}»: ${compararMedidas(previa, mejorMedida)}`,
      });
    }
  }

  // 4c · Compactar otra vez: cada «junto a» deja libre el lugar de donde salió.
  {
    const previa = mejorMedida;
    const c = compactar(mejor);
    if (probar("mover", "quitar los espacios que dejaron los movimientos", c)) {
      marcar({
        pointer: centroDe(mejor),
        selectedIds: [],
        note: `cerré los espacios que dejaron los movimientos: ${compararMedidas(previa, mejorMedida)}`,
      });
    }
  }

  // 5 · Trazo: escalonar sólo la relación que en recta pisa una caja.
  {
    const r = disponerLegible(mejor, { ahora: opts.ahora ? () => 0 : undefined });
    const previa = mejorMedida;
    if (probar("trazo", "escalonar las relaciones que pisan una caja", r.model)) {
      marcar({
        pointer: centroDe(mejor),
        selectedIds: [],
        note: `escaloné las líneas que pisaban cajas: ${compararMedidas(previa, mejorMedida)}`,
      });
    }
  }

  // 6 · Trazo línea por línea (#835): escalonar todas juntas sacrifica las que
  // en recta se leían mejor. Cada relación escalonada se queda sólo si baja el
  // costo; una persona tampoco quiebra una línea que ya se lee.
  {
    const manuales = new Set(mejor.edges.flatMap((e, i) => (esGeometriaManual(e) ? [idDeRelacion(i)] : [])));
    const rutas = rutarRelaciones(cajasDelModelo(mejor), relacionesDelModelo(mejor, rutasDe(mejor)), {
      ahora: opts.ahora ? () => 0 : undefined,
      fijas: manuales,
    });
    let actual = mejor;
    let medida = mejorMedida;
    let escalonadas = 0;
    let descartadas = 0;
    let enderezadas = 0;
    mejor.edges.forEach((e, i) => {
      const id = idDeRelacion(i);
      if (manuales.has(id)) return;
      const quiebres = rutas.get(id);
      // La que ya quedó escalonada por una disposición anterior se prueba recta;
      // la recta se prueba escalonada con el recorrido que propone el ruteo.
      const yaEscalonada = !!e.midpoints?.length && !!e.geometriaAuto;
      if (!yaEscalonada && !quiebres?.length) return;
      const edges = actual.edges.map((x, k) => {
        if (k !== i) return x;
        if (yaEscalonada) {
          const { midpoints, routing, geometriaAuto, ...recta } = x;
          void midpoints; void routing; void geometriaAuto;
          return recta;
        }
        return { ...x, midpoints: quiebres, routing: "orthogonal" as const, geometriaAuto: true };
      });
      const candidato = { ...actual, edges };
      const m = corta(candidato);
      if (m.coste < medida.coste - EPSILON) {
        actual = candidato;
        medida = m;
        if (yaEscalonada) enderezadas++;
        else escalonadas++;
      } else descartadas++;
    });
    const previa = mejorMedida;
    const hechas = [
      escalonadas ? `escaloné ${escalonadas}` : "",
      enderezadas ? `enderecé ${enderezadas}` : "",
    ].filter(Boolean).join(" y ");
    if (
      hechas &&
      probar("trazo", `revisar el trazo línea por línea (${hechas}; ${descartadas} quedaron como estaban)`, actual)
    ) {
      marcar({
        pointer: centroDe(mejor),
        selectedIds: [],
        note: `revisé el trazo línea por línea: ${hechas} — ${compararMedidas(previa, mejorMedida)}`,
      });
    }
  }

  return { nombre, model: mejor, medida: mejorMedida, hipotesis, etapas };
}

/**
 * El informe para quien pidió el cambio: la medida antes → después y cada
 * hipótesis cerrada (✓ adoptada · ✗ descartada), una por línea, para que el
 * razonamiento del agente se lea como la revisión de una persona.
 */
export function informeDeDiseno(d: Diseno): string {
  const adoptadas = d.hipotesis.filter((h) => h.decision === "adoptada").length;
  const cabeza = d.mejoro
    ? `Diseñé la disposición de la vista: ${compararMedidas(d.antes, d.despues)} (probé ${d.hipotesis.length} hipótesis, adopté ${adoptadas}).`
    : `Probé ${d.hipotesis.length} hipótesis y ninguna mejora la vista (cruces ${d.antes.cruces}, líneas sobre cajas ${d.antes.sobreCaja}): la dejé como estaba.`;
  const lineas = d.hipotesis.map((h) => `${h.decision === "adoptada" ? "✓" : "✗"} ${h.descripcion}: ${h.motivo}`);
  return [cabeza, ...lineas].join("\n");
}
