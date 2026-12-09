/**
 * @fileOverview Modo CREATIVO del constructor (PURO). Feature 015, T9 (#338).
 *
 * Un diagrama entero en UNA inferencia. El modelo ve lo que ya hay como Mermaid
 * y responde con el Mermaid completo; el arnés hace el resto de forma
 * determinista: convierte (`fromMermaid`), valida contra la notación, recorta si
 * no entra y publica. Los tipos y la geometría los pone el código; el modelo
 * aporta QUÉ hay y cómo se conecta, que es lo que sabe hacer (#332).
 *
 * Lo que este archivo no negocia:
 *  - **Nunca se publica un grafo vacío** (§P8, SC-006): antes que dejar el
 *    lienzo en blanco, la corrida falla y lo dice.
 *  - **Pisar una vista con contenido lo decide el humano** (§P10, FR-012).
 *  - **El cierre reporta lo verificado**, no el log de llamadas (FR-011).
 *
 * Todo lo que toca el mundo (modelo, MCP) entra por `deps`: acá sólo vive la
 * decisión, y los tests la prueban sin Electron.
 */

import type { GraphData } from "../types";
import type { NotationId } from "../notations";
import { fromMermaid } from "../mcp/from-mermaid";
import { toMermaid } from "../mcp/to-mermaid";
import { fromGraphData, relayout, toGraphData, validate, type DiagramModel } from "../mcp/diagram-builder";
import { partirSiExcede } from "../mcp/particion";
import { qualityFindings, MAX_NODES } from "../mcp/quality";
import { isContainerType } from "../mcp/catalog";
import { plano } from "../mcp/tipo-notacion";
import { loQueSePierde } from "../mcp/view-edit";
import { nombreLibre, type Destino } from "./builder-intent";
import type { DocumentoDeContexto } from "./builder-documentos";

export interface CreativeDeps {
  /** Pide el Mermaid al modelo (la `AiTask` `creative-diagram`). */
  generar: (input: {
    pedido: string;
    existente?: string;
    notation?: string;
    hallazgos?: string[];
    documentos?: DocumentoDeContexto[];
  }) => Promise<string>;
  /** Pide el diagrama CORREGIDO (la `AiTask` `refine-diagram`). Sin esto no hay modo refinar. */
  refinar?: (input: {
    correccion: string;
    existente: string;
    notation?: string;
    historial?: { role: string; content: string }[];
    hallazgos?: string[];
    documentos?: DocumentoDeContexto[];
  }) => Promise<string>;
  /**
   * Deja el grafo en una vista que ya existe (`set_view_graph`). `quita` avisa que
   * la propuesta saca cosas a propósito (una corrección que reemplaza piezas).
   */
  aplicar: (graph: GraphData, vista: string, opts?: { quita?: boolean }) => Promise<{ ok: boolean; texto: string }>;
  /**
   * Abre una pestaña NUEVA con el grafo (`export_as_view`). Sin esto, no hay destino
   * `nueva` ni partición. `enSegundoPlano`: la crea sin activarla (las de detalle, #824).
   */
  crear?: (
    nombre: string,
    graph: GraphData,
    opts?: { enSegundoPlano?: boolean }
  ) => Promise<{ ok: boolean; texto: string }>;
  /** Comprobación contra la app para el cierre (opcional). */
  verificar?: () => Promise<string | undefined>;
}

export interface CreativeInput {
  pedido: string;
  vista: {
    nombre: string;
    notation: NotationId;
    /** Notaciones sumadas a la principal (vista multinotación). */
    notacionesExtra?: NotationId[];
    /** Grafo actual de la vista (vacío/ausente = vista sin contenido). */
    graph?: GraphData | null;
  };
  /** Dónde publicar (`destinoDe`): por defecto, la vista activa. */
  destino?: Destino;
  /** true → el humano ya aceptó que se pise el contenido de la vista. */
  confirmado?: boolean;
  /**
   * Retroalimentación sobre lo dibujado (#806): `pedido` es la corrección y la
   * vista se rehace a partir de lo que tiene. Se aplica directo —lo decidió el
   * humano: ida y vuelta rápida, con «Deshacer»— y el cierre dice qué cambió.
   */
  refinar?: { historial?: { role: string; content: string }[] };
  /** Adjuntos del turno y contexto de referencia del proyecto (#822). */
  documentos?: DocumentoDeContexto[];
  /** Nombres de vista ya usados: las de detalle no chocan con ellos (#824). */
  ocupados?: string[];
}

/** Una vista de detalle lista para crear: lo que la confirmación guarda (#824). */
export interface DetallePendiente {
  nombre: string;
  graph: GraphData;
}

/** Lo que pasó al crear cada vista de detalle. */
export interface DetalleCreado {
  vista: string;
  ok: boolean;
  texto: string;
}

/** `vista` es dónde quedó (o quedaría) la propuesta: el cierre y la confirmación la nombran. */
export type CreativeResult =
  | {
      kind: "listo";
      graph: GraphData;
      reply: string;
      hallazgos: string[];
      vista: string;
      nueva: boolean;
      /** Sólo en una corrección (#806): lo que cambió respecto de lo que había. */
      cambios?: CambiosDeVista;
      /** Vistas de detalle creadas al partir (#824). */
      detalles?: DetalleCreado[];
    }
  | {
      kind: "confirmar";
      texto: string;
      graph: GraphData;
      hallazgos: string[];
      vista: string;
      /** Se crean después de que el humano acepte (#824). */
      detalles?: DetallePendiente[];
    }
  | { kind: "error"; reply: string; hallazgos: string[] };

/** Lo que una corrección dejó distinto, por NOMBRE (los ids cambian en la vuelta por Mermaid). */
export interface CambiosDeVista {
  agregados: string[];
  quitados: string[];
  relacionesNuevas: string[];
  relacionesQuitadas: string[];
}

/** Compara dos estados de la vista. Renombrar una caja se ve como quitar una y agregar otra. */
export function cambiosDeVista(antes: GraphData, despues: GraphData): CambiosDeVista {
  const perdido = loQueSePierde(antes, despues);
  const ganado = loQueSePierde(despues, antes);
  return {
    agregados: ganado.elementos,
    quitados: perdido.elementos,
    relacionesNuevas: ganado.relaciones,
    relacionesQuitadas: perdido.relaciones,
  };
}

/** ¿La corrección no movió nada? */
export const sinCambios = (c: CambiosDeVista) =>
  !c.agregados.length && !c.quitados.length && !c.relacionesNuevas.length && !c.relacionesQuitadas.length;

/** El cierre de una corrección: qué cambió, en criollo y sin inflar. */
export function resumenDeCambios(c: CambiosDeVista, vista: string): string {
  const lista = (xs: string[]) => xs.slice(0, 8).map((x) => `"${x}"`).join(", ") + (xs.length > 8 ? ` y ${xs.length - 8} más` : "");
  const flechas = (xs: string[]) => xs.slice(0, 6).join("; ") + (xs.length > 6 ? ` y ${xs.length - 6} más` : "");
  return [
    `Actualicé la vista "${vista}" con tu corrección.`,
    c.agregados.length ? `- Agregué: ${lista(c.agregados)}.` : "",
    c.quitados.length ? `- Quité: ${lista(c.quitados)}.` : "",
    c.relacionesNuevas.length ? `- Relaciones nuevas: ${flechas(c.relacionesNuevas)}.` : "",
    c.relacionesQuitadas.length ? `- Relaciones que ya no están: ${flechas(c.relacionesQuitadas)}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Cuántos elementos tiene hoy la vista (contenedores incluidos). */
export function cuantosElementos(graph: GraphData | null | undefined): number {
  if (!graph) return 0;
  const sueltos = graph.big_picture?.nodos?.length ?? 0;
  const contenedores = graph.agregados?.length ?? 0;
  const dentro = (graph.agregados ?? []).reduce((n, a) => n + (a.nodos?.length ?? 0), 0);
  return sueltos + contenedores + dentro;
}

/** Lo que ya hay, en el formato que el modelo entiende. */
export function contextoMermaid(vista: CreativeInput["vista"]): string | undefined {
  if (!cuantosElementos(vista.graph)) return undefined;
  return toMermaid(fromGraphData(vista.graph as GraphData, vista.notation));
}

/**
 * Recorta una propuesta que no entra en una vista. Se van los ÚLTIMOS nodos y
 * las aristas que quedan colgando: publicar 60 cajas ilegibles no es cumplir el
 * pedido, y truncar en silencio es peor (FR-013).
 */
export function recortarSiNoEntra(
  model: DiagramModel,
  tope: number = MAX_NODES
): { model: DiagramModel; aviso?: string } {
  if (model.nodes.length <= tope) return { model };
  const quedan = model.nodes.slice(0, tope);
  const ids = new Set(quedan.map((n) => n.id));
  const nombres = new Set(quedan.map((n) => n.nombre));
  const fuera = model.nodes.length - quedan.length;
  return {
    model: {
      ...model,
      nodes: quedan.map((n) => (n.container && !nombres.has(n.container) ? { ...n, container: "" } : n)),
      edges: model.edges.filter((e) => ids.has(e.fuente) && ids.has(e.destino)),
    },
    aviso: `La propuesta traía ${model.nodes.length} elementos y una vista admite ${tope}: quedaron los primeros ${tope} y ${fuera} no entraron. Pedí el resto en otra vista.`,
  };
}

/**
 * Quita los contenedores SIN hijos de una propuesta. El modelo local a veces
 * declara un contenedor y no le mete nada: el lienzo lo dibuja como una banda o
 * marco vacío (regla CONTENEDOR-VACIO de `quality.ts`), justo lo que el humano ve
 * como "elementos sueltos". Se van el contenedor y las aristas que lo tocaban.
 *
 * Si al quitarlos el modelo quedaría vacío no se toca nada: §P8 (el lienzo nunca
 * en blanco) manda sobre la limpieza.
 */
export function quitarContenedoresVacios(model: DiagramModel): {
  model: DiagramModel;
  quitados: string[];
} {
  const conHijos = new Set(
    model.nodes
      .filter((n) => !isContainerType(n.tipo_elemento) && n.container)
      .map((n) => n.container as string)
  );
  const vacios = model.nodes.filter(
    (n) => isContainerType(n.tipo_elemento) && !conHijos.has(n.nombre)
  );
  if (!vacios.length) return { model, quitados: [] };
  const ids = new Set(vacios.map((n) => n.id));
  const limpio: DiagramModel = {
    ...model,
    nodes: model.nodes.filter((n) => !ids.has(n.id)),
    edges: model.edges.filter((e) => !ids.has(e.fuente) && !ids.has(e.destino)),
  };
  if (!limpio.nodes.length) return { model, quitados: [] };
  return { model: limpio, quitados: vacios.map((n) => n.nombre) };
}

/**
 * Los problemas de una propuesta que el modelo PUEDE corregir escribiendo otro
 * Mermaid: lo que el parser no resolvió y los hallazgos graves de calidad.
 *
 * `validate()` queda fuera a propósito: sus errores más frecuentes son
 * propiedades canónicas ausentes (`repo`, `puerto`), que la convención Mermaid
 * no sabe expresar. Pedírselas gastaría el único reintento en algo que el
 * modelo no tiene forma de arreglar, y esa es exactamente la corrida que se
 * quema sin llegar al lienzo (#331). Se declaran igual en el resumen del cierre.
 */
function problemas(model: DiagramModel, hallazgos: string[]): string[] {
  const graves = qualityFindings(model)
    .filter((f) => f.level === "grave")
    .map((f) => f.message);
  return [...hallazgos, ...graves];
}

/**
 * Lo que el humano tiene que mirar aunque no dispare un reintento: los errores de
 * esquema y los AVISOS de calidad. Antes los avisos se calculaban y se tiraban, y
 * el modo creativo publicaba un contenedor vacío o un nombre recortado sin decir
 * nada: el humano veía el problema en el lienzo sin una sola advertencia.
 */
function porRevisar(model: DiagramModel): string[] {
  const avisos = qualityFindings(model)
    .filter((f) => f.level === "aviso")
    .map((f) => f.message);
  return [...validate(model).errors, ...avisos];
}

/**
 * Corre el modo creativo de punta a punta. Un solo reintento: si con los
 * hallazgos en la mano el modelo no mejora, insistir sólo gasta la corrida
 * —tres frenos idénticos y el diagrama vacío fue exactamente #331—.
 */
export async function runCreative(
  input: CreativeInput,
  deps: CreativeDeps
): Promise<CreativeResult> {
  const destino = input.destino ?? { kind: "activa" };
  const nueva = destino.kind === "nueva";
  const nombre = destino.kind === "activa" ? input.vista.nombre : destino.nombre;
  // «en la vista X» con X = la activa es la activa: se confirma con lo que se ve.
  const otra = destino.kind === "vista" && plano(destino.nombre) !== plano(input.vista.nombre);
  if (nueva && !deps.crear) {
    return { kind: "error", reply: "No puedo abrir una pestaña nueva desde acá.", hallazgos: [] };
  }

  // Lo que hay en la activa sólo es contexto si la propuesta va AHÍ: para una
  // pestaña nueva u otra vista, mostrárselo empuja al modelo a extenderlo.
  const existente = nueva || otra ? undefined : contextoMermaid(input.vista);
  // Refinar es sobre la vista abierta y con algo dibujado; si no, es una propuesta común.
  const corrige = Boolean(input.refinar && existente && deps.refinar && cuantosElementos(input.vista.graph));
  let hallazgos: string[] = [];
  let model: DiagramModel | null = null;
  let aviso: string | undefined;

  for (let intento = 0; intento < 2; intento++) {
    let mermaid: string;
    try {
      mermaid = corrige
        ? await deps.refinar!({
            correccion: input.pedido,
            existente: existente!,
            notation: input.vista.notation,
            historial: input.refinar?.historial,
            ...(input.documentos?.length ? { documentos: input.documentos } : {}),
            ...(intento ? { hallazgos } : {}),
          })
        : await deps.generar({
            pedido: input.pedido,
            existente,
            notation: input.vista.notation,
            ...(input.documentos?.length ? { documentos: input.documentos } : {}),
            ...(intento ? { hallazgos } : {}),
          });
    } catch (e: any) {
      return { kind: "error", reply: `No pude pensar el diagrama: ${e?.message ?? e}`, hallazgos };
    }

    if (!mermaid.trim()) {
      hallazgos = ["La respuesta no traía ningún diagrama Mermaid."];
      model = null;
      continue;
    }

    // Con todas las notaciones de la vista: si no, un tipo de una sumada se
    // reescribía en silencio al más parecido de la principal.
    const parsed = fromMermaid(mermaid, [input.vista.notation, ...(input.vista.notacionesExtra ?? [])], { nombre });
    const recortado = recortarSiNoEntra(parsed.model);
    model = recortado.model;
    aviso = recortado.aviso;
    hallazgos = problemas(model, parsed.hallazgos);

    // Un diagrama sin elementos no se publica ni se reintenta a ciegas: se dice.
    if (!model.nodes.length) {
      hallazgos = ["El diagrama propuesto no tiene ningún elemento."];
      continue;
    }
    // Una corrección que vuelve IGUAL no se aplicó (#808): el modelo no supo dónde
    // escribirla. Se le dice una vez; el aviso es para él, no un pendiente del humano.
    if (corrige && !hallazgos.length && sinCambios(cambiosDeVista(input.vista.graph!, toGraphData(model)))) {
      if (intento === 0) {
        hallazgos = [
          "El diagrama que devolviste es IGUAL al actual: la corrección no se aplicó. " +
            "Hacela visible: cambiá el nombre de las cajas afectadas, o agregá, quitá o reconectá lo que corresponda.",
        ];
        continue;
      }
      hallazgos = [];
    }
    if (!hallazgos.length) break;
  }

  if (!model || !model.nodes.length) {
    return {
      kind: "error",
      reply: [
        "No conseguí un diagrama publicable y no voy a dejar la vista en blanco.",
        ...hallazgos.map((h) => `- ${h}`),
      ].join("\n"),
      hallazgos,
    };
  }

  // La validación DECIDE (#824): si el diagrama excede el presupuesto de la
  // notación y tiene por dónde cortar, se publica una panorámica y una vista de
  // detalle por contenedor, en vez de avisar «partilo» y publicarlo igual. Una
  // corrección no se parte: el humano está ajustando lo que ya tiene.
  const particion = !corrige && deps.crear ? partirSiExcede(model) : null;
  if (particion) model = particion.panoramica;

  // Limpieza determinista antes de publicar: fuera los contenedores vacíos que el
  // modelo local suele dejar (bandas fantasma que el humano lee como "sueltos").
  const limpieza = quitarContenedoresVacios(model);
  model = limpieza.model;
  // Disposición MEDIDA (#824): de las estrategias que el asesor propone para este
  // diagrama, la de menos cruces y líneas sobre cajas. Una corrección conserva la
  // geometría que el humano ya ve: ahí no se rehace.
  if (!corrige) model = disponerMedido(model);

  const ocupados = [...(input.ocupados ?? []), nombre];
  const detalles: DetallePendiente[] = (particion?.detalles ?? []).map((d) => {
    const nombreDetalle = nombreLibre(d.nombre, ocupados);
    ocupados.push(nombreDetalle);
    return { nombre: nombreDetalle, graph: toGraphData(disponerMedido(quitarContenedoresVacios(d.model).model)) };
  });

  const graph = toGraphData(model);
  const notaLimpieza = limpieza.quitados.length
    ? `Quité ${limpieza.quitados.length} contenedor(es) vacío(s) que el modelo dejó sin elementos: ${limpieza.quitados
        .map((n) => `"${n}"`)
        .join(", ")}.`
    : "";
  const resumen = [
    `Propuesta: ${model.nodes.length} elemento(s) y ${model.edges.length} relación(es) en ${
      nueva ? "la pestaña nueva " : ""
    }"${nombre}".`,
    particion?.motivo,
    aviso,
    notaLimpieza,
    (() => {
      const revisar = [...hallazgos, ...porRevisar(model!)];
      return revisar.length ? `Quedó por revisar:\n${revisar.map((h) => `- ${h}`).join("\n")}` : "";
    })(),
  ]
    .filter(Boolean)
    .join("\n\n");

  // Una corrección se aplica directo (#806): el humano ya dijo qué quiere y el
  // respaldo de la corrida ofrece «Deshacer». Lo que sí se le debe es la cuenta
  // exacta de lo que cambió —y no tocar nada si la corrección no movió nada—.
  if (corrige) {
    const cambios = cambiosDeVista(input.vista.graph!, graph);
    if (sinCambios(cambios)) {
      return {
        kind: "error",
        reply:
          "Leí tu corrección pero el diagrama me quedó igual al que ya está, así que no toqué la vista. " +
          "Decime qué pieza cambiar o con qué reemplazarla.",
        hallazgos,
      };
    }
    const r = await deps.aplicar(graph, nombre, { quita: cambios.quitados.length + cambios.relacionesQuitadas.length > 0 });
    if (!r.ok) return { kind: "error", reply: `No pude aplicar la corrección: ${r.texto}`, hallazgos };
    // Sólo los problemas de ESTA corrección. Las notas de calidad del diagrama
    // entero («sin descripción», «ocurre sin causa») ya estaban antes: repetirlas
    // en cada ida y vuelta tapa lo único que el humano quiere leer, qué cambió.
    const revisar = hallazgos;
    return {
      kind: "listo",
      graph,
      reply: [
        resumenDeCambios(cambios, nombre),
        aviso,
        notaLimpieza,
        revisar.length ? `Quedó por revisar:\n${revisar.map((h) => `- ${h}`).join("\n")}` : "",
        await deps.verificar?.(),
      ]
        .filter(Boolean)
        .join("\n\n"),
      hallazgos,
      vista: nombre,
      nueva: false,
      cambios,
    };
  }

  // Pisar lo que el humano tiene dibujado lo decide el humano (§P10, FR-012). Una
  // pestaña nueva no pisa nada, así que no se pregunta (#431). Otra vista nombrada
  // se pregunta SIEMPRE: su contenido no se ve desde acá.
  if (!nueva && !input.confirmado) {
    if (otra) {
      return {
        kind: "confirmar",
        texto: `Esto reemplaza el contenido de la vista "${nombre}" (lo que se repita por nombre conserva su posición)${conDetalles(detalles)}. ¿La publico?`,
        graph,
        hallazgos,
        vista: nombre,
        ...(detalles.length ? { detalles } : {}),
      };
    }
    if (cuantosElementos(input.vista.graph)) {
      return {
        kind: "confirmar",
        texto: `La vista "${nombre}" ya tiene ${cuantosElementos(
          input.vista.graph
        )} elemento(s) y esto la reemplaza (lo que se repita por nombre conserva su posición)${conDetalles(detalles)}. ¿La publico?`,
        graph,
        hallazgos,
        vista: nombre,
        ...(detalles.length ? { detalles } : {}),
      };
    }
  }

  const r = nueva ? await deps.crear!(nombre, graph) : await deps.aplicar(graph, nombre);
  if (!r.ok) return { kind: "error", reply: `No pude publicarlo: ${r.texto}`, hallazgos };
  const creados = await crearDetalles(detalles, deps);

  // La verificación mira la vista ACTIVA: para una pestaña nueva hablaría de otra cosa.
  const verificacion = nueva ? undefined : await deps.verificar?.();
  return {
    kind: "listo",
    graph,
    reply: [resumen, r.texto, resumenDeDetalles(creados), verificacion].filter(Boolean).join("\n\n"),
    hallazgos,
    vista: nombre,
    nueva,
    ...(creados.length ? { detalles: creados } : {}),
  };
}

/** La estrategia de menos cruces entre las que el asesor propone (#824). */
function disponerMedido(model: DiagramModel): DiagramModel {
  return relayout(model, { strategy: "auto" });
}

const conDetalles = (detalles: DetallePendiente[]) =>
  detalles.length ? ` y abre ${detalles.length} vista(s) de detalle` : "";

/** Crea las vistas de detalle SIN activarlas: el humano se queda en la panorámica (#824). */
export async function crearDetalles(
  detalles: DetallePendiente[],
  deps: Pick<CreativeDeps, "crear">
): Promise<DetalleCreado[]> {
  const creados: DetalleCreado[] = [];
  for (const d of detalles) {
    const r = await deps.crear!(d.nombre, d.graph, { enSegundoPlano: true });
    creados.push({ vista: d.nombre, ok: r.ok, texto: r.texto });
  }
  return creados;
}

/** Qué vistas de detalle quedaron y cuáles no, para el cierre. */
export function resumenDeDetalles(creados: DetalleCreado[]): string {
  if (!creados.length) return "";
  const bien = creados.filter((c) => c.ok).map((c) => `«${c.vista}»`);
  const mal = creados.filter((c) => !c.ok).map((c) => `«${c.vista}» (${c.texto.slice(0, 120)})`);
  return [
    bien.length ? `Vistas de detalle abiertas en pestañas: ${bien.join(", ")}.` : "",
    mal.length ? `No pude abrir: ${mal.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
