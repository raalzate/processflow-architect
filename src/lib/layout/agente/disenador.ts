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
 *  2. MIDE cada una con la misma medida que usa el producto (`medir`);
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
import { disponerLegible } from "../legible";
import { cajas, centro, medir, seCortan, trazos } from "./geometria";
import { conTamanos } from "./ordenar";

export interface MedidaCorta {
  cruces: number;
  sobreCaja: number;
  encimadas: number;
  fuera: number;
  /** Puntas de flecha que comparten el mismo punto de una caja. */
  puntas: number;
  etiquetasTapadas: number;
  coste: number;
}

export interface Hipotesis {
  tipo: "disposicion" | "orden" | "trazo" | "mover";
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
  /** Ronda de «Seguir mejorando»: más profundidad = más movimientos locales. */
  profundidad?: number;
  /**
   * Techo de tiempo de los movimientos LOCALES, contado desde que empiezan.
   * Las disposiciones globales y el trazo son pocas y siempre corren: si el
   * reloj fuera uno solo, una máquina lenta las gastaría todas y no quedaría
   * nada para mover cajas —el resultado dependería del equipo—.
   */
  presupuestoMs?: number;
  ahora?: () => number;
}

const MAX_PARADAS = 8;
/** Movimientos locales por ronda de profundidad. */
const MOVIMIENTOS_POR_RONDA = 8;
/** Una mejora menor que esto es ruido de la medida, no una decisión. */
const EPSILON = 0.05;

type Nodo = DiagramModel["nodes"][number];

const corta = (m: DiagramModel): MedidaCorta => {
  const x = medir(m);
  return {
    cruces: x.cruces,
    sobreCaja: x.sobreCaja,
    encimadas: x.encimadas,
    fuera: x.fuera,
    puntas: x.anclajesCompartidos,
    etiquetasTapadas: x.etiquetasTapadas,
    coste: x.coste,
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
  ] as const;
  const cambios = partes.filter(([, x, y]) => x !== y).map(([n, x, y]) => `${n} ${x}→${y}`);
  return cambios.length ? cambios.join(" · ") : `cruces ${a.cruces}, sin cambios`;
}

/** Por qué una hipótesis no sirve, en palabras de quien mira el lienzo. */
function porQueNo(h: MedidaCorta, mejor: MedidaCorta): string {
  if (h.encimadas > mejor.encimadas) return `encima ${h.encimadas} caja(s)`;
  if (h.fuera > mejor.fuera) return `saca ${h.fuera} caja(s) de su contenedor`;
  if (h.cruces > mejor.cruces) return `más cruces (${h.cruces} contra ${mejor.cruces})`;
  if (h.sobreCaja > mejor.sobreCaja) return `más líneas sobre cajas (${h.sobreCaja} contra ${mejor.sobreCaja})`;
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

export function disenarDisposicion(m0: DiagramModel, notation: NotationId, opts: DisenoOpts = {}): Diseno {
  const ahora = opts.ahora ?? (() => Date.now());
  const profundidad = Math.max(1, opts.profundidad ?? 1);
  const presupuesto = opts.presupuestoMs ?? 4000 * profundidad;
  let inicio = ahora();
  const queda = () => ahora() - inicio < presupuesto;

  const antes = corta(m0);
  let mejor = m0;
  let mejorMedida = antes;
  const hipotesis: Hipotesis[] = [];
  const etapas: Etapa[] = [];
  /** Una decisión adoptada: la parada del cursor y la geometría que dejó. */
  const marcar = (parada: AgentTarget) => etapas.push({ model: mejor, parada });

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

  // 1 · Disposiciones globales del registro, y con el orden de grupos sugerido.
  // Rehacer todo el lienzo sólo vale en la primera ronda: «seguir mejorando»
  // parte de lo que ya se aceptó y trabaja local.
  if (profundidad === 1) {
    const estrategias = Object.keys(LAYOUT_STRATEGIES) as LayoutStrategy[];
    let ganadora: string | null = null;
    for (const s of estrategias) {
      const r = conTamanos(relayoutConMedida(m0, { strategy: s, ahora: () => 0 }).model, notation);
      if (probar("disposicion", `disposición «${LAYOUT_STRATEGIES[s].label}»`, r)) ganadora = LAYOUT_STRATEGIES[s].label;
    }
    if (opts.laneOrder?.length) {
      const base = (mejor.meta.layout?.strategy as LayoutStrategy | undefined) ?? undefined;
      const r = conTamanos(reorderLanesConMedida(m0, opts.laneOrder, { strategy: base, ahora: () => 0 }).model, notation);
      if (probar("orden", `orden de grupos sugerido: ${opts.laneOrder.join(" → ")}`, r)) ganadora = "el orden de grupos sugerido";
    }
    if (ganadora) {
      marcar({
        pointer: centroDe(mejor),
        selectedIds: [],
        note: `probé ${hipotesis.length} disposiciones: me quedo con ${ganadora} (${compararMedidas(antes, mejorMedida)})`,
      });
    }
  }

  inicio = ahora();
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

  // 3 · Movimientos locales: la caja que más cruza se prueba en el lugar de
  // cada hermana (mismo contenedor). Una que no mejora no se vuelve a probar.
  const intentadas = new Set<string>();
  for (let paso = 0; paso < MOVIMIENTOS_POR_RONDA * profundidad && queda(); paso++) {
    const porCaja = crucesPorCaja(mejor);
    const candidata = mejor.nodes
      .filter((n) => hoja(n) && ubicada(n) && !intentadas.has(n.id) && (porCaja.get(n.id) ?? 0) > 0)
      .sort((a, b) => (porCaja.get(b.id) ?? 0) - (porCaja.get(a.id) ?? 0))[0];
    if (!candidata) break;
    intentadas.add(candidata.id);
    // Primera ronda: hermanas del mismo contenedor. Más profundo, cualquier caja
    // del mismo grupo de primer nivel: es un cambio más grande y se prueba después.
    const raizDe = raices(mejor);
    const mismoLugar = (n: Nodo) =>
      profundidad > 1 ? raizDe.get(n.id) === raizDe.get(candidata.id) : n.container === candidata.container;
    const hermanas = mejor.nodes.filter((n) => n.id !== candidata.id && hoja(n) && ubicada(n) && mismoLugar(n));
    let elegido: { m: DiagramModel; medida: MedidaCorta; con: Nodo } | null = null;
    for (const h of hermanas) {
      const m = intercambiar(mejor, candidata, h);
      const medida = corta(m);
      if (!elegido || medida.coste < elegido.medida.coste) elegido = { m, medida, con: h };
    }
    if (!elegido) continue;
    const previa = mejorMedida;
    if (probar("mover", `mover «${candidata.nombre}» al lugar de «${elegido.con.nombre}»`, elegido.m)) {
      const c = elegido.m.nodes.find((n) => n.id === candidata.id)!;
      marcar({
        pointer: { x: Math.round(c.x! + c.width! / 2), y: Math.round(c.y! + c.height! / 2) },
        selectedIds: [candidata.id, elegido.con.id],
        anchorId: candidata.id,
        note: `moví «${candidata.nombre}» al lugar de «${elegido.con.nombre}»: ${compararMedidas(previa, elegido.medida)}`,
      });
    }
  }

  // 4 · Trazo: escalonar sólo la relación que en recta pisa una caja.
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

  const mejoro = mejorMedida.coste < antes.coste - EPSILON;
  return {
    model: mejoro ? mejor : m0,
    antes,
    despues: mejoro ? mejorMedida : antes,
    hipotesis,
    paradas: mejoro ? recortar(etapas).map((e) => e.parada) : [],
    etapas: mejoro ? recortar(etapas) : [],
    mejoro,
  };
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
