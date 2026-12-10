/**
 * @fileOverview EDITAR la vista abierta del proyecto (PURO). Feature 015, T3 (#341).
 *
 * Hasta acá la única puerta del agente al lienzo era `export_as_view`, que
 * REEMPLAZA la pestaña entera. Por eso «agregá un elemento en la vista actual»
 * no existía como acción: lo que el agente escribía iba al workspace del MCP y
 * el lienzo del humano no cambiaba nunca (#332). Esto es la acción que faltaba:
 * una operación chica sobre el grafo de UNA vista.
 *
 * El cambio se hace sobre `DiagramModel` —donde viven `addNode`, `updateEdge` y
 * compañía, ya probadas— y vuelve a `GraphData`. Esa ida y vuelta pierde lo que
 * el modelo del constructor no representa, así que `fundir()` lo reaplica desde
 * el grafo previo: la geometría que el humano movió, el `viewRef` del drill-down
 * y los quiebres y anclas que dibujó a mano (#344). Sin eso, agregar una caja le
 * borraba al humano el trabajo de acomodar el diagrama.
 */

import { organizarVista } from "../layout/agente/organizar";
import { disenarDisposicion, informeDeDiseno } from "../layout/agente/disenador";
import { copiarGeometria, trazarVista, type Trazo } from "../layout/agente/geometria-grafo";
import { conTamanos } from "../layout/agente/ordenar";
import type { Propuesta } from "../layout/agente/revision";
import type { AgentTarget } from "./agent-presence";
import type { GraphData, GraphLink, GraphNode } from "../types";
import type { ElementMetadata } from "../element-metadata";
import { isNotationContainer, type NotationId } from "../notations";
import { listaDeNotaciones, tiposDeNotaciones } from "../multi-notation";
import {
  addContainer,
  addEdge,
  addNode,
  fromGraphData,
  removeEdge,
  removeNode,
  toGraphData,
  updateEdge,
  updateNode,
  type BuilderNode,
  type DiagramModel,
} from "./diagram-builder";
import { mergeProjectGraph } from "./project-update";
import { patchSpec, sanitizeSpec } from "../element-spec";
import { normalizarTipo, plano } from "./tipo-notacion";

/** Operación de edición sobre el grafo de una vista. */
export type ViewEdit =
  | {
      kind: "add-element";
      name: string;
      type: string;
      container?: string;
      description?: string;
      /** De dónde sale: va al campo `fuente`, nunca a la descripción (#636). */
      source?: string;
      /** Tecnologías; sin `icon`, el logo sale de ellas (#643). */
      tags?: string[];
      /** Icono de TECNOLOGÍA del catálogo (`list_icons`). */
      icon?: string;
    }
  | {
      kind: "update-element";
      name: string;
      newName?: string;
      type?: string;
      description?: string;
      source?: string;
      container?: string;
      /** Referencias por CLAVE (repo, puerto, owner): agrega o reemplaza, no borra las otras. */
      metadata?: ElementMetadata[];
      /** Tecnologías (reemplaza la lista). Sin icono elegido, el logo sale de ellas (#643). */
      tags?: string[];
      /** Icono de TECNOLOGÍA del catálogo; "" lo quita (vuelve el del tipo). */
      icon?: string;
      /**
       * Subvista pedida por NOMBRE (lo que manda el agente, #638). La app la
       * resuelve a `subviewId` con `resolverSubvista` antes de aplicar: este
       * módulo no conoce las vistas del proyecto.
       */
      subview?: string;
      /** Id de la vista a la que entra el elemento; null = desenlazar. */
      subviewId?: string | null;
    }
  | { kind: "remove-element"; name: string }
  | { kind: "add-edge"; from: string; to: string; label?: string; dashed?: boolean; arrow?: GraphLink["arrow"] }
  | {
      kind: "update-edge";
      from: string;
      to: string;
      label?: string;
      dashed?: boolean;
      arrow?: GraphLink["arrow"];
      /** true → da vuelta la relación (el «invertí la flecha» del humano). */
      invert?: boolean;
    }
  | { kind: "remove-edge"; from: string; to: string }
  | {
      kind: "set-graph";
      graph: GraphData;
      /**
       * true = el agente QUIERE quitar lo que el grafo entrante no trae. Sin
       * esto, reemplazar una vista que pierde elementos o relaciones se rechaza
       * con la lista (#636): un grafo armado de memoria las omitía en silencio.
       */
      allowRemovals?: boolean;
    }
  /**
   * Escribe la SPEC de un elemento de la vista (feature 019). Antes la única
   * forma de que un agente externo escribiera el contrato de una caja del lienzo
   * era el ciclo largo `get_view importAs` → `set_element_spec` →
   * `export_as_view replace`, que pisa la pestaña entera para cambiar una ficha.
   * `merge: true` parchea (lo del humano se conserva); una spec vacía sin merge
   * borra la que hubiera, igual que en la ficha.
   */
  | { kind: "set-spec"; name: string; spec: unknown; merge?: boolean }
  /**
   * Ordenar la GEOMETRÍA sin tocar la estructura. Sin más, ajusta contenedores
   * y cajas encimadas (#815). Con `depth: "design"` corre el agente de
   * disposición: hipótesis medidas y cerradas (031); `round` > 1 es «seguir
   * mejorando». `proposals` son movimientos que propuso la revisión del modelo
   * («mover X junto a Y», #835): hipótesis que se miden como las demás.
   * `routing` cambia el trazo de toda la vista; `restore` repone la geometría
   * de un grafo dado (deshacer exacto).
   */
  | {
      kind: "arrange";
      depth?: "local" | "design";
      round?: number;
      laneOrder?: string[];
      proposals?: Propuesta[];
      routing?: Trazo;
      restore?: GraphData;
    };

/** Como lo nombra el menú Relaciones → Toda la vista. */
const NOMBRE_TRAZO: Record<Trazo, string> = { straight: "rectas", curved: "curvas", orthogonal: "escalonadas" };

export type ViewEditResult =
  | {
      ok: true;
      graph: GraphData;
      message: string;
      /** Recorrido del cursor que decidió la propia edición; si falta, la app lo deriva. */
      paradas?: AgentTarget[];
      /**
       * Geometría tras cada parada, para que el lienzo muestre el trabajo una
       * decisión por vez (#833). La última es `graph`.
       */
      etapas?: GraphData[];
    }
  | { ok: false; error: string };

/** Campos por NODO que `DiagramModel` no representa y hay que devolver desde el previo. */
const EXTRAS_NODO = ["viewRef", "nivel", "isGroup", "fragmentOp", "fragmentParts"] as const;
/** Campos por ARISTA que dibuja el humano y el modelo no lleva. */
const EXTRAS_ARISTA = [
  "midpoints",
  "midpoint",
  "labelOffset",
  "sourceAnchor",
  "targetAnchor",
  "orden",
  "messageKind",
] as const;

type Arista = Omit<GraphLink, "tipo" | "source" | "target">;

const lista = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

const nodosDe = (g: GraphData): (Omit<GraphNode, "agregado"> & Record<string, unknown>)[] => [
  ...lista<any>(g?.big_picture?.nodos),
  ...lista<any>(g?.agregados).flatMap((a) => lista<any>(a?.nodos)),
];

const aristasDe = (g: GraphData): Arista[] => [
  ...(g.big_picture?.aristas ?? []),
  ...(g.agregados ?? []).flatMap((a) => a.aristas ?? []),
  ...(g.politicas_inter_agregados ?? []),
];

/** Reaplica a un objeto los campos del previo que la ida y vuelta no lleva. */
function conExtras<T extends Record<string, any>>(
  actualizado: T,
  previo: Record<string, any> | undefined,
  campos: readonly string[]
): T {
  if (!previo) return actualizado;
  const salida: Record<string, any> = { ...actualizado };
  for (const campo of campos) {
    if (previo[campo] !== undefined && salida[campo] === undefined) salida[campo] = previo[campo];
  }
  return salida as T;
}

/**
 * Funde el grafo recalculado sobre el que ya estaba en la vista.
 *
 * `mergeProjectGraph` conserva lo de nivel proyecto (notas, hotspots,
 * responsables) y la geometría por id. Acá se suma lo que se perdía en la
 * conversión: los extras por nodo y por arista (#344). La arista se busca por
 * sus extremos porque no tiene id.
 */
export function fundir(actual: GraphData, entrante: GraphData): GraphData {
  const { graph } = mergeProjectGraph(actual, entrante);
  const previosNodo = new Map(nodosDe(actual).map((n) => [n.id, n]));
  const previasAristas = new Map(aristasDe(actual).map((e) => [`${e.fuente}→${e.destino}`, e]));

  const nodo = (n: any) => conExtras(n, previosNodo.get(n.id), EXTRAS_NODO);
  const arista = (e: Arista) =>
    conExtras(e, previasAristas.get(`${e.fuente}→${e.destino}`), EXTRAS_ARISTA);

  return {
    ...graph,
    big_picture: {
      ...graph.big_picture,
      nodos: (graph.big_picture?.nodos ?? []).map(nodo),
      aristas: (graph.big_picture?.aristas ?? []).map(arista),
    },
    agregados: (graph.agregados ?? []).map((a) => ({
      ...a,
      nodos: (a.nodos ?? []).map(nodo),
      aristas: (a.aristas ?? []).map(arista),
    })),
    politicas_inter_agregados: (graph.politicas_inter_agregados ?? []).map(arista),
  };
}

/**
 * Reconcilia los ids del grafo entrante con los del previo cuando el NOMBRE
 * coincide. El modo creativo va y vuelve por Mermaid, donde el id se sanea, así
 * que la misma caja vuelve con otro id y la fusión la trataba como nueva: la
 * posición que el humano le había dado se perdía (FR-006).
 */
export function reconciliarIds(actual: GraphData, entrante: GraphData): GraphData {
  const porNombre = new Map<string, string[]>();
  for (const n of nodosDe(actual)) {
    const k = plano(n.nombre);
    porNombre.set(k, [...(porNombre.get(k) ?? []), n.id]);
  }
  const yaUsados = new Set(nodosDe(entrante).map((n) => n.id));
  const mapa = new Map<string, string>();
  for (const n of nodosDe(entrante)) {
    const candidatos = porNombre.get(plano(n.nombre)) ?? [];
    // Sólo cuando NO hay duda: un nombre repetido no dice qué caja es cuál.
    if (candidatos.length === 1 && candidatos[0] !== n.id && !yaUsados.has(candidatos[0])) {
      mapa.set(n.id, candidatos[0]);
    }
  }
  if (!mapa.size) return entrante;
  const id = (x: string) => mapa.get(x) ?? x;
  const nodo = (n: any) => ({ ...n, id: id(n.id) });
  const arista = (e: Arista) => ({ ...e, fuente: id(e.fuente), destino: id(e.destino) });
  return {
    ...entrante,
    big_picture: {
      ...entrante.big_picture,
      nodos: (entrante.big_picture?.nodos ?? []).map(nodo),
      aristas: (entrante.big_picture?.aristas ?? []).map(arista),
    },
    agregados: (entrante.agregados ?? []).map((a) => ({
      ...a,
      nodos: (a.nodos ?? []).map(nodo),
      aristas: (a.aristas ?? []).map(arista),
    })),
    politicas_inter_agregados: (entrante.politicas_inter_agregados ?? []).map(arista),
  };
}

/** El elemento del modelo que se llama así (o el motivo por el que no hay UNO). */
function porNombre(model: Pick<DiagramModel, "nodes">, nombre: string): { node: BuilderNode } | { error: string } {
  const buscado = plano(nombre ?? "");
  if (!buscado) return { error: "Falta el nombre del elemento." };
  const exactos = model.nodes.filter((n) => plano(n.nombre) === buscado);
  const hallados = exactos.length ? exactos : model.nodes.filter((n) => n.id === nombre.trim());
  if (hallados.length === 1) return { node: hallados[0] };
  if (hallados.length > 1) {
    // Elegir por el humano entre dos cajas homónimas es justo lo que FR-010 prohíbe.
    return {
      error: `Hay ${hallados.length} elementos llamados "${nombre}" (${hallados
        .map((n) => `${n.tipo_elemento}${n.container ? ` en ${n.container}` : ""}`)
        .join(", ")}). Preguntá cuál antes de tocarlo.`,
    };
  }
  const opciones = model.nodes.map((n) => `"${n.nombre}"`).join(", ") || "(ninguno)";
  return { error: `No hay ningún elemento llamado "${nombre}" en la vista. Los que hay: ${opciones}.` };
}

/** Notaciones de la vista en texto, para los mensajes de error. */
const nombreDeNotaciones = (lista: readonly NotationId[]) => lista.join(" + ");

/**
 * El tipo, resuelto contra las notaciones de la vista (§P6). En una vista
 * multinotación vale cualquiera de sus notaciones: rechazar un tipo de una
 * notación sumada rompería justo lo que el humano pidió mezclar.
 */
function tipoValido(tipo: string, notaciones: readonly NotationId[]): { tipo: string } | { error: string } {
  const validos = tiposDeNotaciones(notaciones, { includeContainers: true });
  const r = normalizarTipo(tipo, validos);
  if ("tipo" in r) return r;
  const sugerencia = r.sugerido ? ` ¿Quisiste decir "${r.sugerido}"?` : "";
  return {
    error: `"${tipo}" no es un tipo de ${nombreDeNotaciones(notaciones)}.${sugerencia} Los válidos: ${validos.join(", ")}.`,
  };
}

/**
 * Aplica una operación al grafo de una vista y devuelve el grafo nuevo.
 * No muta nada: el renderer decide qué hacer con el resultado.
 */
/**
 * El grafo entrante de un `set-graph`, revisado antes de tocar el proyecto.
 *
 * El modo creativo ya valida su propuesta, pero `set_view_graph` también la usa
 * un cliente MCP de afuera (Claude Code), y ahí no hay nadie que revise: un JSON
 * bien formado con la forma equivocada llegaba hasta el estado del renderer.
 * Se comprueba lo mínimo que hace publicable a un grafo: que las listas sean
 * listas, que cada caja tenga nombre y que su tipo exista en la notación —con la
 * sugerencia más parecida cuando no, que es lo que deja corregirlo (§P6).
 */
export function revisarGrafoEntrante(
  graph: GraphData,
  notation: NotationId | readonly NotationId[]
): { ok: true } | { ok: false; error: string } {
  const notaciones = listaDeNotaciones(notation);
  if (!graph || typeof graph !== "object") return { ok: false, error: "El grafo entrante no es un objeto." };
  const listas: [string, unknown][] = [
    ["big_picture.nodos", graph.big_picture?.nodos],
    ["big_picture.aristas", graph.big_picture?.aristas],
    ["agregados", graph.agregados],
  ];
  for (const [donde, valor] of listas) {
    if (valor !== undefined && !Array.isArray(valor)) {
      return { ok: false, error: `El grafo entrante trae "${donde}" y no es una lista.` };
    }
  }

  const validos = tiposDeNotaciones(notaciones, { includeContainers: true });
  const cajas: { nombre: unknown; tipo: unknown }[] = [
    ...nodosDe(graph).map((n) => ({ nombre: n?.nombre, tipo: n?.tipo_elemento })),
    ...(graph.agregados ?? []).map((a) => ({ nombre: a?.nombre_agregado, tipo: a?.tipo_contenedor })),
  ];
  for (const caja of cajas) {
    if (typeof caja.nombre !== "string" || !caja.nombre.trim()) {
      return { ok: false, error: "Hay una caja sin nombre en el grafo entrante." };
    }
    if (typeof caja.tipo !== "string" || !caja.tipo.trim()) {
      return { ok: false, error: `"${caja.nombre}" no declara tipo.` };
    }
    const r = normalizarTipo(caja.tipo, validos);
    if ("error" in r) {
      const sugerencia = r.sugerido ? ` ¿Quisiste decir "${r.sugerido}"?` : "";
      return {
        ok: false,
        error: `"${caja.nombre}" usa el tipo "${caja.tipo}", que no existe en ${nombreDeNotaciones(notaciones)}.${sugerencia} Los válidos: ${validos.join(", ")}.`,
      };
    }
  }
  return { ok: true };
}

/** Lo que un reemplazo de vista quitaría, por NOMBRE (lo que el humano reconoce). */
export interface PerdidaDeVista {
  elementos: string[];
  relaciones: string[];
}

/**
 * Qué elementos y relaciones de la vista actual no vienen en el grafo entrante.
 * Compara por nombre y no por id: la vuelta por Mermaid o por otro agente cambia
 * los ids de las mismas cajas, y eso no es perderlas (ver `reconciliarIds`).
 */
export function loQueSePierde(actual: GraphData, entrante: GraphData): PerdidaDeVista {
  const nombres = (g: GraphData) => {
    const porId = new Map<string, string>();
    for (const n of nodosDe(g)) porId.set(n.id, n.nombre);
    for (const a of g.agregados ?? []) porId.set(`agg-${a.nombre_agregado}`, a.nombre_agregado);
    return porId;
  };
  const cajas = (g: GraphData) => [
    ...nodosDe(g).map((n) => n.nombre),
    ...(g.agregados ?? []).map((a) => a.nombre_agregado),
  ];
  const nombreA = nombres(actual);
  const nombreE = nombres(entrante);
  // Un extremo puede ser un contenedor nombrado directamente (no por id).
  const extremo = (m: Map<string, string>, x: string) => m.get(x) ?? x;
  const clave = (a: string, b: string) => `${plano(a)}→${plano(b)}`;

  const quedan = new Set(cajas(entrante).map(plano));
  const relacionesQueQuedan = new Set(
    aristasDe(entrante).map((e) => clave(extremo(nombreE, e.fuente), extremo(nombreE, e.destino)))
  );
  return {
    elementos: cajas(actual).filter((n) => !quedan.has(plano(n))),
    relaciones: aristasDe(actual)
      .map((e) => [extremo(nombreA, e.fuente), extremo(nombreA, e.destino)] as const)
      .filter(([a, b]) => !relacionesQueQuedan.has(clave(a, b)))
      .map(([a, b]) => `${a} → ${b}`),
  };
}

/** El rechazo de un reemplazo que perdería algo, con la salida para cada caso. */
export function explicarPerdida(p: PerdidaDeVista): string | null {
  if (!p.elementos.length && !p.relaciones.length) return null;
  const lista = (xs: string[]) => xs.slice(0, 10).join(", ") + (xs.length > 10 ? ` y ${xs.length - 10} más` : "");
  const partes = [];
  if (p.elementos.length) partes.push(`${p.elementos.length} elemento(s): ${lista(p.elementos)}`);
  if (p.relaciones.length) partes.push(`${p.relaciones.length} relación(es): ${lista(p.relaciones)}`);
  return (
    `El grafo entrante QUITARÍA de la vista ${partes.join("; ")}. No se aplicó nada. ` +
    "Si querés conservarlas, agregalas al grafo (o usá update_view_element / add_view_edge para cambios puntuales). " +
    "Si quitarlas es a propósito, reintentá con allowRemovals: true."
  );
}

export function applyViewEdit(
  actual: GraphData,
  edit: ViewEdit,
  /** La notación de la vista, o todas las de una vista multinotación (principal primero). */
  notation: NotationId | readonly NotationId[]
): ViewEditResult {
  const notaciones = listaDeNotaciones(notation);
  if (edit.kind === "arrange" && edit.restore) {
    return { ok: true, graph: copiarGeometria(actual, edit.restore), message: "Repuse la geometría anterior de la vista.", paradas: [] };
  }
  if (edit.kind === "arrange" && edit.routing) {
    const r = trazarVista(actual, edit.routing);
    return {
      ok: true,
      graph: r.graph,
      message: r.cambiadas
        ? `Dejé ${NOMBRE_TRAZO[edit.routing]} ${r.cambiadas} relación(es) de la vista.`
        : `Las relaciones de la vista ya eran ${NOMBRE_TRAZO[edit.routing]}.`,
      paradas: [],
    };
  }
  if (edit.kind === "arrange" && edit.depth === "design") {
    const modelo = conTamanos(fromGraphData(actual, notaciones[0]), notaciones[0]);
    const d = disenarDisposicion(modelo, notaciones[0], {
      profundidad: edit.round,
      laneOrder: edit.laneOrder,
      propuestas: edit.proposals,
    });
    return {
      ok: true,
      graph: d.mejoro ? copiarGeometria(actual, toGraphData(d.model)) : actual,
      message: informeDeDiseno(d),
      paradas: d.paradas,
      etapas: d.etapas.map((e) => copiarGeometria(actual, toGraphData(e.model))),
    };
  }
  if (edit.kind === "arrange") {
    const o = organizarVista(actual, notaciones[0]);
    return {
      ok: true,
      graph: o.graph,
      message: o.movidas.length
        ? `Vista ordenada: ajusté ${o.movidas.length} caja(s) o contenedor(es) sin tocar el resto.`
        : "La vista ya estaba ordenada: no encontré cajas encimadas ni contenedores que ajustar.",
    };
  }
  if (edit.kind === "set-graph") {
    // La forma primero: contar los elementos de algo que no tiene la forma de un
    // grafo es donde reventaba, y el mensaje útil es el de la forma.
    const revision = revisarGrafoEntrante(edit.graph, notaciones);
    if (!revision.ok) return revision;
    const nodos = nodosDe(edit.graph).length + (edit.graph.agregados?.length ?? 0);
    // §P8: ningún camino deja el lienzo en blanco.
    if (!nodos) return { ok: false, error: "El grafo entrante no tiene elementos: no se publica vacío." };
    if (!edit.allowRemovals) {
      const perdida = explicarPerdida(loQueSePierde(actual, edit.graph));
      if (perdida) return { ok: false, error: perdida };
    }
    return {
      ok: true,
      graph: fundir(actual, reconciliarIds(actual, edit.graph)),
      message: `Vista reemplazada: ${nodos} elemento(s).`,
    };
  }

  if (edit.kind === "set-spec") {
    // Una spec sólo cambia la ficha. La conversión al modelo del constructor
    // regenera layout e identidades de aristas y contenedores: en colaboración
    // esas identidades nuevas se interpretaban como flechas adicionales.
    const contenedores = actual.agregados ?? [];
    const candidatos = [
      ...nodosDe(actual),
      ...contenedores.map((a) => ({ id: a.id ?? `agg-${a.nombre_agregado}`, nombre: a.nombre_agregado, tipo_elemento: a.tipo_contenedor, spec: a.spec })),
    ] as BuilderNode[];
    const r = porNombre({ nodes: candidatos }, edit.name);
    if ("error" in r) return { ok: false, error: r.error };
    const guardada = edit.merge ? patchSpec(r.node.spec, edit.spec) : sanitizeSpec(edit.spec);
    const conSpec = <T extends { id: string }>(n: T): T => n.id === r.node.id ? { ...n, spec: guardada } : n;
    const graph: GraphData = {
      ...actual,
      big_picture: { ...actual.big_picture, nodos: (actual.big_picture?.nodos ?? []).map(conSpec) },
      agregados: contenedores.map((a) => ({
        ...a,
        ...((a.id ?? `agg-${a.nombre_agregado}`) === r.node.id ? { spec: guardada } : {}),
        nodos: (a.nodos ?? []).map(conSpec),
      })),
    };
    const message = !guardada
      ? edit.merge
        ? `El parche de "${r.node.nombre}" no traía nada: la especificación quedó como estaba.`
        : `Especificación de "${r.node.nombre}" borrada (llegó vacía).`
      : `Especificación de "${r.node.nombre}" guardada en la vista: ${guardada.stories.length} paso(s), ${guardada.requirements.length} requisito(s), ${guardada.criteria.length} criterio(s).`;
    return { ok: true, graph, message };
  }

  const model = fromGraphData(actual, notaciones[0]);
  let nuevo: DiagramModel;
  /** La caja que se mudó de grupo: pierde su lugar viejo (ver update-element). */
  let mudada: string | undefined;
  let message: string;

  try {
    switch (edit.kind) {
      case "add-element": {
        const t = tipoValido(edit.type, notaciones);
        if ("error" in t) return { ok: false, error: t.error };
        const base = {
          nombre: edit.name?.trim(),
          tipo_elemento: t.tipo,
          descripcion: edit.description,
          ...(edit.source?.trim() ? { source: edit.source.trim() } : {}),
          ...(edit.tags?.length ? { tags_tecnologia: edit.tags } : {}),
          ...(edit.icon?.trim() ? { icono: edit.icon.trim() } : {}),
        };
        if (!base.nombre) return { ok: false, error: "Falta el nombre del elemento." };
        nuevo = isNotationContainer(t.tipo)
          ? addContainer(model, base).model
          : addNode(model, { ...base, container: edit.container ?? "" }).model;
        message = `"${base.nombre}" (${t.tipo}) agregado a la vista.`;
        break;
      }
      case "update-element": {
        const r = porNombre(model, edit.name);
        if ("error" in r) return { ok: false, error: r.error };
        let tipo: string | undefined;
        if (edit.type) {
          const t = tipoValido(edit.type, notaciones);
          if ("error" in t) return { ok: false, error: t.error };
          tipo = t.tipo;
        }
        nuevo = updateNode(model, r.node.id, {
          ...(edit.newName ? { nombre: edit.newName } : {}),
          ...(edit.description !== undefined ? { descripcion: edit.description } : {}),
          ...(edit.source !== undefined ? { source: edit.source } : {}),
          ...(edit.metadata?.length ? { metadata: edit.metadata } : {}),
          ...(tipo ? { tipo_elemento: tipo } : {}),
          ...(edit.tags !== undefined ? { tags_tecnologia: edit.tags } : {}),
          ...(edit.icon !== undefined ? { icono: edit.icon.trim() || undefined } : {}),
        });
        if (edit.subview !== undefined && edit.subviewId === undefined) {
          return { ok: false, error: "La subvista no se resolvió contra las vistas del proyecto." };
        }
        if (edit.subviewId !== undefined) {
          // El subproceso es un ELEMENTO que se abre en otra vista; un contenedor
          // ya agrupa lo que tiene dentro y la ficha no lo ofrece.
          if (isNotationContainer(r.node.tipo_elemento)) {
            return { ok: false, error: `"${r.node.nombre}" es un contenedor: el subproceso se enlaza desde un elemento.` };
          }
          const viewRef = edit.subviewId ?? undefined;
          nuevo = {
            ...nuevo,
            nodes: nuevo.nodes.map((n) => (n.id === r.node.id ? { ...n, viewRef } : n)),
          };
        }
        if (edit.container !== undefined && !isNotationContainer(r.node.tipo_elemento)) {
          // Mudarse de grupo es también mudarse de LUGAR: el lienzo decide la
          // pertenencia por geometría, así que una caja que se queda donde
          // estaba vuelve a su grupo viejo. Sin posición, el acomodo del agente
          // le busca hueco dentro del grupo nuevo y la mano la lleva ahí.
          if ((r.node.container ?? "") !== edit.container) mudada = r.node.id;
          nuevo = {
            ...nuevo,
            nodes: nuevo.nodes.map((n) => (n.id === r.node.id ? { ...n, container: edit.container } : n)),
          };
        }
        message = `"${r.node.nombre}" actualizado.`;
        break;
      }
      case "remove-element": {
        const r = porNombre(model, edit.name);
        if ("error" in r) return { ok: false, error: r.error };
        nuevo = removeNode(model, r.node.id);
        message = `"${r.node.nombre}" eliminado de la vista.`;
        break;
      }
      case "add-edge": {
        const f = porNombre(model, edit.from);
        if ("error" in f) return { ok: false, error: f.error };
        const t = porNombre(model, edit.to);
        if ("error" in t) return { ok: false, error: t.error };
        nuevo = addEdge(model, {
          fuente: f.node.id,
          destino: t.node.id,
          ...(edit.label ? { descripcion: edit.label } : {}),
          ...(edit.dashed !== undefined ? { dashed: edit.dashed } : {}),
          ...(edit.arrow ? { arrow: edit.arrow } : {}),
        });
        message = `Relación "${f.node.nombre}" → "${t.node.nombre}" agregada.`;
        break;
      }
      case "update-edge": {
        const f = porNombre(model, edit.from);
        if ("error" in f) return { ok: false, error: f.error };
        const t = porNombre(model, edit.to);
        if ("error" in t) return { ok: false, error: t.error };
        // La relación puede estar dibujada al revés de como la nombra el humano.
        const derecha = model.edges.find((e) => e.fuente === f.node.id && e.destino === t.node.id);
        const revés = model.edges.find((e) => e.fuente === t.node.id && e.destino === f.node.id);
        const actualEdge = derecha ?? revés;
        if (!actualEdge) {
          return {
            ok: false,
            error: `No hay una relación entre "${f.node.nombre}" y "${t.node.nombre}".`,
          };
        }
        const patch = {
          ...(edit.label !== undefined ? { descripcion: edit.label } : {}),
          ...(edit.dashed !== undefined ? { dashed: edit.dashed } : {}),
          ...(edit.arrow ? { arrow: edit.arrow } : {}),
        };
        nuevo = updateEdge(model, actualEdge.fuente, actualEdge.destino, patch);
        if (edit.invert) {
          nuevo = {
            ...nuevo,
            edges: nuevo.edges.map((e) =>
              e.fuente === actualEdge.fuente && e.destino === actualEdge.destino
                ? { ...e, fuente: actualEdge.destino, destino: actualEdge.fuente }
                : e
            ),
          };
        }
        message = edit.invert
          ? `Relación entre "${f.node.nombre}" y "${t.node.nombre}" invertida.`
          : `Relación entre "${f.node.nombre}" y "${t.node.nombre}" actualizada.`;
        break;
      }
      case "remove-edge": {
        const f = porNombre(model, edit.from);
        if ("error" in f) return { ok: false, error: f.error };
        const t = porNombre(model, edit.to);
        if ("error" in t) return { ok: false, error: t.error };
        const existe = model.edges.find(
          (e) =>
            (e.fuente === f.node.id && e.destino === t.node.id) ||
            (e.fuente === t.node.id && e.destino === f.node.id)
        );
        if (!existe) {
          return { ok: false, error: `No hay una relación entre "${f.node.nombre}" y "${t.node.nombre}".` };
        }
        nuevo = removeEdge(model, existe.fuente, existe.destino);
        message = `Relación entre "${f.node.nombre}" y "${t.node.nombre}" eliminada.`;
        break;
      }
    }
  } catch (e: any) {
    // Los errores de `diagram-builder` ya están escritos para que el modelo se
    // corrija en el turno siguiente: se pasan tal cual.
    return { ok: false, error: String(e?.message ?? e) };
  }

  // `fundir` repone la geometría por id: la caja mudada de grupo la pierde
  // DESPUÉS, o volvería a su lugar viejo, afuera del grupo nuevo.
  const graph = sinLugar(fundir(actual, toGraphData(nuevo)), mudada);
  // `fundir` repone el viewRef previo (#344: que una edición no borre el
  // drill-down). Desenlazar es justo pedir borrarlo, así que va después.
  if (edit.kind === "update-element" && edit.subviewId === null) {
    return { ok: true, graph: sinViewRef(graph, nuevo.nodes.find((n) => plano(n.nombre) === plano(edit.newName ?? edit.name))?.id), message };
  }
  return { ok: true, graph, message };
}

/** El grafo con un elemento sin posición: el acomodo del agente le busca hueco. */
function sinLugar(g: GraphData, id: string | undefined): GraphData {
  if (!id) return g;
  const nodo = (n: any) => {
    if (n.id !== id) return n;
    const { x: _x, y: _y, ...resto } = n;
    return resto;
  };
  return {
    ...g,
    big_picture: g.big_picture ? { ...g.big_picture, nodos: (g.big_picture.nodos ?? []).map(nodo) } : g.big_picture,
    agregados: (g.agregados ?? []).map((a) => ({ ...a, nodos: (a.nodos ?? []).map(nodo) })),
  };
}

/** El grafo sin el enlace a subvista de un elemento. */
function sinViewRef(g: GraphData, id: string | undefined): GraphData {
  if (!id) return g;
  const nodo = (n: any) => {
    if (n.id !== id) return n;
    const { viewRef: _fuera, ...resto } = n;
    return resto;
  };
  return {
    ...g,
    big_picture: { ...g.big_picture, nodos: (g.big_picture?.nodos ?? []).map(nodo) },
    agregados: (g.agregados ?? []).map((a) => ({ ...a, nodos: (a.nodos ?? []).map(nodo) })),
  };
}
