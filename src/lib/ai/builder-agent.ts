/**
 * @fileOverview Bucle del agente CONSTRUCTOR. 014 (#308).
 *
 * El analista razona sobre el modelo; éste lo CAMBIA. El bucle es el mismo ReAct
 * de siempre —una acción por turno— pero con dos diferencias que importan:
 *
 *  1. Las herramientas no las inventa el agente: son las del MCP de Processflow,
 *     ejecutadas por el transporte EN MEMORIA (el mismo que usa el playground de
 *     `/mcp`), así que no hace falta encender el servidor HTTP ni abrir un puerto.
 *  2. Nada destructivo se ejecuta sin el sí del humano: `judgeCall` devuelve
 *     `confirmar` y la corrida se detiene ahí, con su estado serializable, hasta
 *     que alguien responda (§P10).
 *
 * Todo lo que decide vive en `builder-tools.ts` y `builder-run.ts` (puro, con
 * test). Acá está lo que no se puede probar sin Electron: llamar al MCP y al
 * modelo. Por eso ambas cosas entran por `deps`, y los tests las sustituyen.
 */

import type { AgentStep } from "../agent-types";
import type { AiMode, RemoteProvider } from "./remote-settings";
import { chooseProvider, route, type AiTask } from "./router";
import { builderTurnTask } from "./tasks";
import { motorDelConstructor } from "./agent-engine";
import { cliAvailable } from "./providers";
import {
  buildToolMenu,
  judgeCall,
  ordenDeConstruir,
  parseBuilderAction,
  type BuilderCall,
  type ToolSpec,
} from "./builder-tools";
import {
  answerUser,
  applyObservation,
  askUser,
  cancelRun,
  extendRun,
  preguntaDeContinuar,
  pendingConfirmation,
  resolveConfirmation,
  runFinished,
  startRun,
  pistaDeHerramienta,
  fueraDelDeshacer,
  planDeshacer,
  preguntaDeDeshacer,
  relecturaEsteril,
  ultimoErrorReal,
  summarizeRun,
  yaEjecutada,
  yaRespondida,
  type BuilderOption,
  type BuilderRunState,
} from "./builder-run";
import { lineaRutaBase } from "../source-base";
import type { VistaConocida } from "../mcp/app-actions";
import type { GraphData } from "../types";
import type { NotationId } from "../notations";
import { tiposDeNotaciones } from "../multi-notation";
import { classifyIntent, destinoDe, nombreLibre, opcionesDeModo, pideDisposicion, pideTrazo, type Intencion } from "./builder-intent";
import { laneNames, laneSummary } from "../mcp/arrange";
import { planEditorCall } from "./builder-editor";
import {
  runCreative,
  contextoMermaid,
  cuantosElementos,
  crearDetalles,
  resumenDeDetalles,
  type CreativeResult,
  type DetallePendiente,
} from "./builder-creative";
import { builderAnswerTask, creativeDiagramTask, intentTask, orderLanesTask, refineDiagramTask, reviewLayoutTask } from "./tasks";
import { cajasMovibles, informeVisual, type Propuesta } from "../layout/agente/revision";
import { conTamanos } from "../layout/agente/ordenar";
import { fromGraphData } from "../mcp/diagram-builder";
import { hostBridge } from "@/lib/host-bridge";
import { seccionDeDocumentos, type DocumentoDeContexto } from "./builder-documentos";

/** Tope de documentos por turno del bucle ReAct: se re-inyectan en cada paso (#822). */
const DOCUMENTOS_POR_TURNO = 12_000;

/** La vista que el humano está mirando: el «acá» de sus pedidos (015). */
export interface VistaActiva {
  nombre: string;
  notation: NotationId;
  /** Notaciones sumadas a la principal (vista multinotación). */
  notacionesExtra?: NotationId[];
  graph?: GraphData | null;
}

export interface BuilderDeps {
  listTools: () => Promise<ToolSpec[]>;
  callTool: (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; texto: string }>;
  generate: (prompt: string, system: string, mode: AiMode, provider?: RemoteProvider, model?: string) => Promise<string>;
  /** Pide el diagrama completo en Mermaid (modo creativo, 015). */
  generarDiagrama: (
    input: Parameters<NonNullable<typeof creativeDiagramTask.buildPrompt>>[0],
    ctx: { mode: AiMode; provider?: RemoteProvider; model?: string }
  ) => Promise<string>;
  /** Pide el diagrama de la vista ya CORREGIDO con la retroalimentación del humano (#806). */
  refinarDiagrama: (
    input: Parameters<NonNullable<typeof refineDiagramTask.buildPrompt>>[0],
    ctx: { mode: AiMode; provider?: RemoteProvider; model?: string }
  ) => Promise<string>;
  /** Desempate de intención cuando las reglas no alcanzan (#800). */
  clasificar: (
    input: Parameters<NonNullable<typeof intentTask.buildPrompt>>[0],
    ctx: { mode: AiMode; provider?: RemoteProvider; model?: string }
  ) => Promise<{ modo: Intencion["modo"]; motivo: string }>;
  /** Responde una consulta sobre la vista abierta, sin herramientas (#800). */
  responder: (
    input: Parameters<NonNullable<typeof builderAnswerTask.buildPrompt>>[0],
    ctx: { mode: AiMode; provider?: RemoteProvider; model?: string }
  ) => Promise<string>;
  /** ¿Hay un CLI (Claude Code / Codex) que razone por el constructor? (#666) */
  cliDisponible: () => boolean;
  /** Orden de los grupos por su lectura natural, como «Organizar → Sugerir con IA» (031). */
  sugerirOrden?: (
    input: Parameters<NonNullable<typeof orderLanesTask.buildPrompt>>[0],
    ctx: { mode: AiMode; provider?: RemoteProvider; model?: string }
  ) => Promise<string[]>;
  /**
   * Revisión del lienzo por el modelo (#835): lee lo que se ve y propone
   * «mover X junto a Y». El agente de disposición las prueba y las mide.
   */
  revisarDisposicion?: (
    input: Parameters<NonNullable<typeof reviewLayoutTask.buildPrompt>>[0],
    ctx: { mode: AiMode; provider?: RemoteProvider; model?: string }
  ) => Promise<Propuesta[]>;
}

export interface BuilderAgentInput {
  message: string;
  vistas: VistaConocida[];
  notation?: string;
  /** Repertorio permitido (ids del perfil). */
  allow: string[];
  mode: AiMode;
  provider?: RemoteProvider;
  model?: string;
  /** La vista abierta y su contenido (015): sin esto no hay modo creativo ni editor. */
  vista?: VistaActiva;
  history?: { role: string; content: string }[];
  /**
   * Adjuntos del turno y contexto de referencia del proyecto (#822). Antes el
   * Constructor no recibía ninguno: «según el adjunto» se construía a ciegas.
   */
  documentos?: DocumentoDeContexto[];
  /**
   * Ruta base de las fuentes del proyecto (#670). El constructor nunca corre con
   * el motor local (#666), así que la ruta siempre llega a un motor que la usa.
   */
  sourceBase?: string;
  onStep?: (step: AgentStep) => void;
  deps?: Partial<BuilderDeps>;
}

export interface BuilderAgentResult {
  reply: string;
  steps: AgentStep[];
  state: BuilderRunState;
  /** Presente cuando la pausa es la confirmación de una acción destructiva. */
  pendiente?: { call: BuilderCall; alcance: string };
}

const electron = (): any => hostBridge();

/**
 * Cinturón por turno: `motorDelConstructor` decide al arrancar, pero en modo
 * `cli` el router cae al motor local si el CLI deja de responder. Esa caída, en
 * el constructor, se corta acá en vez de ejecutarse (#666).
 */
function sinMotorLocal(task: AiTask<any, any>, prompt: string, mode: AiMode): void {
  if (chooseProvider(task, prompt.length, { mode }).provider === "local") {
    throw new Error("el constructor no corre con la IA local y el CLI no está disponible");
  }
}

/** Herramientas y ejecución REALES: el transporte en memoria del proceso main. */
export const defaultBuilderDeps: BuilderDeps = {
  listTools: async () => {
    const api = electron();
    if (!api?.mcpPlaygroundListTools) throw new Error("El MCP sólo está disponible en la app de escritorio.");
    return (await api.mcpPlaygroundListTools()) as ToolSpec[];
  },
  callTool: async (name, args) => {
    const api = electron();
    const r = await api.mcpPlaygroundCall(name, args);
    return { ok: Boolean(r?.ok) && !r?.isError, texto: (r?.blocks ?? []).join("\n") };
  },
  generate: async (prompt, system, mode, provider, model) => {
    sinMotorLocal(builderTurnTask, prompt, mode);
    const r = await route(builderTurnTask, { prompt, system }, { mode, provider, model });
    return r.output;
  },
  generarDiagrama: async (input, ctx) => {
    sinMotorLocal(creativeDiagramTask, creativeDiagramTask.buildPrompt!(input).prompt, ctx.mode);
    const r = await route(creativeDiagramTask, input, ctx);
    return r.output;
  },
  refinarDiagrama: async (input, ctx) => {
    sinMotorLocal(refineDiagramTask, refineDiagramTask.buildPrompt!(input).prompt, ctx.mode);
    const r = await route(refineDiagramTask, input, ctx);
    return r.output;
  },
  clasificar: async (input, ctx) => {
    sinMotorLocal(intentTask, intentTask.buildPrompt!(input).prompt, ctx.mode);
    const r = await route(intentTask, input, ctx);
    return r.output;
  },
  responder: async (input, ctx) => {
    sinMotorLocal(builderAnswerTask, builderAnswerTask.buildPrompt!(input).prompt, ctx.mode);
    const r = await route(builderAnswerTask, input, ctx);
    return r.output;
  },
  cliDisponible: () => cliAvailable(),
  // Tarea ligera: devuelve NOMBRES en orden, nunca coordenadas; la medida decide si se usa.
  sugerirOrden: async (input, ctx) => (await route(orderLanesTask, input, ctx)).output,
  // Sólo nombres de cajas, nunca coordenadas: el parse descarta lo inventado.
  revisarDisposicion: async (input, ctx) => (await route(reviewLayoutTask, input, ctx)).output,
};

const SYSTEM = [
  "Sos el agente CONSTRUCTOR de Processflow Architect.",
  "Construís y modificás el modelo del usuario llamando herramientas, de a UNA por turno.",
  'Respondé SIEMPRE con UN objeto JSON: {"tool":"<nombre>","args":{…}} para actuar,',
  'o {"pregunta":"<qué necesitás saber>","opciones":["…","…"]} cuando el pedido sea ambiguo',
  "—preguntá con opciones concretas en vez de suponer—,",
  'o {"final":"<qué hiciste, en español>"} cuando la tarea esté terminada.',
  "Nunca inventes herramientas ni argumentos: usá sólo los del menú.",
  // Un CLI agéntico busca esas herramientas entre las SUYAS, no las encuentra y
  // contesta que no puede (#806). No son suyas: el JSON es la llamada.
  "Las herramientas del menú NO las ejecutás vos y no tienen que estar instaladas en tu sesión: escribís el JSON y la app las ejecuta y te devuelve el resultado.",
  "Nunca digas que no tenés herramientas ni pidas que te las habiliten.",
  "Antes de construir, orientate (get_app_state / list_views). Antes de cerrar, validá y exportá.",
  "OJO: el diagrama que construís vive en el workspace del MCP, NO en el proyecto de la app.",
  "get_app_state seguirá diciendo 0 elementos mientras trabajás: eso es normal, no es que se haya perdido.",
  "Usá get_diagram para verlo y export_as_view UNA vez al final para dejarlo en el lienzo del humano.",
].join(" ");

/** Prompt del turno: menú, pedido, y lo observado hasta ahora. */
export function buildBuilderPrompt(
  input: Pick<BuilderAgentInput, "message" | "notation" | "sourceBase" | "documentos">,
  menu: string,
  state: BuilderRunState,
  /** Cuántas observaciones se re-inyectan y cuánto de cada una. */
  recorte: { observaciones: number; porObservacion: number } = { observaciones: 6, porObservacion: 400 }
): string {
  const observado = state.pasos
    .slice(-recorte.observaciones)
    .map(
      (p) =>
        `- ${p.tool}(${JSON.stringify(p.args)}) → ${p.ok ? "OK" : "ERROR"}: ${p.texto.slice(0, recorte.porObservacion)}`
    )
    .join("\n");
  // Las decisiones del humano NO se recortan nunca: son lo único del contexto
  // que el agente no puede volver a averiguar solo, y perderlas lo dejaba
  // preguntando lo mismo en círculos (#324).
  const decididas = state.decisiones.length
    ? `YA LO DECIDIÓ EL HUMANO (no vuelvas a preguntarlo):\n${state.decisiones
        .map((d) => `- ${d.pregunta} → ${d.eleccion}`)
        .join("\n")}`
    : "";
  // Lo YA HECHO tampoco se recorta: sin esto el modelo local vuelve a crear el
  // diagrama que acaba de crear, porque su evidencia era una observación vieja
  // que el recorte se llevó (#325).
  const hecho = state.cambios.length
    ? `YA HECHO en esta corrida (no lo repitas):\n${state.cambios.map((c) => `- ${c.texto}`).join("\n")}`
    : "";
  // Dónde vive el trabajo. Sin esto el modelo consultaba `get_app_state`, veía el
  // proyecto vacío y volvía a crear el diagrama desde cero (#327).
  const enCurso = state.diagrama
    ? `DIAGRAMA EN CURSO: "${state.diagrama.nombre}" (id ${state.diagrama.id}), ya fijado — NO crees otro.\n` +
      "Vive en el workspace del MCP: `get_app_state` y `get_view` miran el proyecto de la app y NO lo muestran. " +
      "Para ver lo construido usá `get_diagram`; para que el humano lo vea, terminá con `export_as_view`."
    : "";
  return [
    `PEDIDO DEL USUARIO:\n${input.message}`,
    // Va en CADA turno del bucle: con menos tope que en una sola inferencia (#822).
    seccionDeDocumentos(input.documentos, DOCUMENTOS_POR_TURNO),
    decididas,
    enCurso,
    hecho,
    input.notation ? `NOTACIÓN DE LA VISTA EN CURSO: ${input.notation}` : "",
    lineaRutaBase(input.sourceBase),
    `HERRAMIENTAS DISPONIBLES:\n${menu}`,
    observado ? `LO QUE YA HICISTE:\n${observado}` : "Todavía no hiciste nada.",
    `Pasos restantes: ${state.restantes}.`,
    'Tu próximo turno: UN objeto JSON, nada más.',
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * ¿El turno es una PREGUNTA al humano? El modelo la escribe con opciones; acá se
 * normalizan a `BuilderOption` (id estable, label legible). Una pregunta sin
 * opciones no es una pausa útil —deja al humano escribiendo prosa otra vez—, así
 * que se ignora y el bucle sigue.
 */
export function preguntaDelTurno(raw: string): { texto: string; opciones: BuilderOption[] } | null {
  let obj: any = null;
  try {
    const start = raw.indexOf("{");
    if (start < 0) return null;
    obj = JSON.parse(raw.slice(start, raw.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  const texto = obj?.pregunta ?? obj?.question;
  const crudas = obj?.opciones ?? obj?.options;
  if (typeof texto !== "string" || !texto.trim() || !Array.isArray(crudas) || crudas.length < 2) {
    return null;
  }
  const opciones = crudas
    .map((o: unknown, i: number) =>
      typeof o === "string"
        ? { id: `op${i + 1}`, label: o.trim() }
        : { id: String((o as any)?.id ?? `op${i + 1}`), label: String((o as any)?.label ?? "").trim() }
    )
    .filter((o) => o.label);
  return opciones.length >= 2 ? { texto: texto.trim(), opciones } : null;
}

/**
 * ¿El turno dice que el modelo «no tiene las herramientas»? Pasa con los CLIs
 * agénticos: ven un menú de herramientas, las buscan entre las propias y, al no
 * encontrarlas, piden que se las habiliten (#806).
 */
export function diceQueNoTieneHerramientas(raw: string): boolean {
  const t = (raw ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/"tool"\s*:/.test(t)) return false;
  return (
    /no\s+(tengo|cuento\s+con|dispongo\s+de|veo|encuentro)[^.{}]{0,60}herramientas/.test(t) ||
    /herramientas[^.{}]{0,60}no\s+estan\s+(disponibles|habilitadas)/.test(t) ||
    /habilit\w*[^.{}]{0,40}(processflow|herramientas|mcp)/.test(t)
  );
}

/** Las salidas cuando no hay con qué correr el constructor sin la IA local (#666). */
export function opcionesSinMotor(): BuilderOption[] {
  return [
    {
      id: "ajustes",
      label: "Abrir Ajustes de IA",
      accion: "abrir-ajustes-ia",
      detalle: "Elegir el modo CLI o configurar la IA remota.",
    },
    { id: "cancelar", label: "Cancelar", accion: "cancelar" },
  ];
}

/**
 * El modo con el que corre ESTA corrida: el de Ajustes, salvo que sea el motor
 * local, que no se usa nunca para construir (#666). Devuelve el resultado de
 * bloqueo cuando no hay arnés ni nube a mano: la corrida no arranca.
 */
function conMotor(
  input: BuilderAgentInput,
  deps: BuilderDeps,
  steps: AgentStep[],
  estado: BuilderRunState
): { input: BuilderAgentInput } | { bloqueo: BuilderAgentResult } {
  const motor = motorDelConstructor(input.mode, { cli: deps.cliDisponible() });
  if (motor.kind === "bloqueado") {
    const paso: AgentStep = { type: "question", content: motor.texto };
    steps.push(paso);
    input.onStep?.(paso);
    return {
      bloqueo: {
        reply: motor.texto,
        steps,
        state: askUser(estado, { texto: motor.texto, opciones: opcionesSinMotor() }),
      },
    };
  }
  if (motor.mode !== input.mode) {
    const paso: AgentStep = { type: "decision", content: `Motor: ${motor.motivo}.` };
    steps.push(paso);
    input.onStep?.(paso);
  }
  return { input: { ...input, mode: motor.mode } };
}

/** El lienzo antes de tocarlo: lo que usa «Deshacer» (#666). */
function respaldoDe(input: BuilderAgentInput): NonNullable<BuilderRunState["respaldo"]> {
  return {
    vista: input.vista?.nombre,
    graph: input.vista?.graph ?? null,
    vistas: input.vistas.map((v) => v.name),
  };
}

/**
 * Cierra la corrida con el respaldo a bordo y, si dejó cambios en el lienzo que
 * se pueden revertir, con la opción de deshacerlos. Una corrida detenida en una
 * pregunta no la ofrece todavía: no terminó.
 */
function conDeshacer(r: BuilderAgentResult, respaldo: BuilderRunState["respaldo"]): BuilderAgentResult {
  const state = { ...r.state, respaldo: r.state.respaldo ?? respaldo };
  if (state.pregunta || state.cancelada || !planDeshacer(state).length) return { ...r, state };
  return { ...r, state: askUser(state, preguntaDeDeshacer()) };
}

/** ¿El modelo dio por terminada la tarea? */
function textoFinal(raw: string): string | null {
  const m = raw.match(/"final"\s*:\s*"([\s\S]*?)"\s*[},]/);
  return m ? m[1].replace(/\\n/g, "\n").trim() : null;
}

async function bucle(
  input: BuilderAgentInput,
  deps: BuilderDeps,
  tools: ToolSpec[],
  estadoInicial: BuilderRunState,
  steps: AgentStep[]
): Promise<BuilderAgentResult> {
  // El constructor nunca corre con el motor local (#666): el menú va completo,
  // sin la poda que exigía su ventana chica.
  const menu = buildToolMenu(tools, input.allow);
  let state = estadoInicial;
  const paso = (s: AgentStep) => {
    steps.push(s);
    input.onStep?.(s);
  };

  while (!runFinished(state)) {
    const prompt = buildBuilderPrompt(input, menu, state);

    let raw: string;
    try {
      raw = await deps.generate(prompt, SYSTEM, input.mode, input.provider, input.model);
    } catch (e: any) {
      return { reply: `No pude pensar el próximo paso: ${e?.message ?? e}`, steps, state };
    }

    // El modelo creyó que las herramientas eran SUYAS y avisa que no las tiene:
    // eso no es una pregunta para el humano (#806). Se le explica una vez; si
    // insiste, la corrida termina diciendo qué pasó en vez de mostrar botones
    // que no llevan a ningún lado.
    if (diceQueNoTieneHerramientas(raw)) {
      const avisos = state.pasos.filter((p) => p.tool === "(sin herramientas)").length;
      if (avisos >= 1) {
        return {
          reply:
            "El motor de IA no siguió el protocolo: insiste en que no tiene las herramientas, cuando las ejecuta la app. " +
            "No toqué el lienzo. Probá decirlo de otra forma o cambiar de motor en Ajustes.",
          steps,
          state,
        };
      }
      const recordatorio =
        "Las herramientas del menú las ejecuta LA APP, no vos: no hace falta que estén en tu sesión. " +
        'Respondé con el JSON de la llamada ({"tool":"…","args":{…}}) y vas a recibir el resultado.';
      paso({ type: "observation", content: recordatorio });
      state = applyObservation(state, { tool: "(sin herramientas)", args: {} }, { ok: false, texto: recordatorio }, { neutra: true });
      continue;
    }

    const consulta = preguntaDelTurno(raw);
    if (consulta) {
      const decidido = yaRespondida(state, consulta.texto);
      if (decidido) {
        // Volver a frenar al humano por algo que ya contestó es el bucle de
        // #324: se le devuelve su propia decisión y la corrida sigue.
        const recordatorio = `Ya lo respondió el humano: ${decidido}. Seguí con eso, no vuelvas a preguntarlo.`;
        paso({ type: "observation", content: recordatorio });
        state = applyObservation(state, { tool: "(pregunta repetida)", args: {} }, { ok: false, texto: recordatorio });
        continue;
      }
      paso({ type: "question", content: consulta.texto });
      return { reply: consulta.texto, steps, state: askUser(state, consulta) };
    }

    const fin = textoFinal(raw);
    if (fin) {
      return { reply: await cierre(state, deps, input.allow, fin), steps, state };
    }

    const parsed = parseBuilderAction(raw, input.allow);
    if ("error" in parsed) {
      // El error vuelve al modelo como observación: es corregible y no toca el modelo.
      paso({ type: "observation", content: parsed.error });
      state = applyObservation(state, { tool: "(inválida)", args: {} }, { ok: false, texto: parsed.error });
      continue;
    }

    const veredicto = judgeCall(parsed.call, {
      tools,
      vistas: input.vistas,
      notation: input.notation,
      notacionesExtra: input.vista?.notacionesExtra,
      // El diagrama en curso manda: su notación es la que valida los tipos, y su
      // nombre el que nombra la vista al publicar (#331).
      diagrama: state.diagrama,
    });

    if (veredicto.kind === "rechazar") {
      paso({ type: "observation", content: veredicto.motivo });
      state = applyObservation(state, parsed.call, { ok: false, texto: veredicto.motivo });
      continue;
    }

    if (veredicto.kind === "ejecutar" && veredicto.call.tool === "create_diagram" && state.diagrama) {
      // Crear otro diagrama es la forma en que el modelo "resolvía" no ver su
      // trabajo en `get_app_state`: quedaban tres a medias y ninguno publicado.
      const recordatorio =
        `Ya tenés el diagrama "${state.diagrama.nombre}" (id ${state.diagrama.id}) fijado y con contenido. ` +
        "No crees otro: seguí con add_container/add_node/add_edge y publicá con export_as_view.";
      paso({ type: "observation", content: recordatorio });
      state = applyObservation(
        state,
        { tool: "(create repetido)", args: {} },
        { ok: false, texto: recordatorio },
        { neutra: true }
      );
      continue;
    }

    if (veredicto.kind === "ejecutar") {
      // Releer algo que no pudo cambiar no es orientarse: es girar. Se le devuelve
      // el resultado que ya tenía, sin gastar el viaje al MCP (#326).
      const anterior = relecturaEsteril(state, veredicto.call);
      if (anterior !== undefined) {
        // Devolverle el texto que ya tiene no le sirve de nada: si releía era
        // porque algo le falló, y lo que necesita es QUÉ HACER con el error
        // (#328). La primera vez es neutra: corregirse no es girar.
        // Sólo errores del MCP: citar los pasos del arnés hacía que el mensaje se
        // anidara sobre sí mismo y creciera en cada vuelta (#330).
        const ultimoError = ultimoErrorReal(state);
        // El aviso suave se da UNA vez. Repetirlo palabra por palabra no cambia
        // lo que hace el modelo —tres frenos idénticos y la corrida muerta con
        // el diagrama vacío (#331)—: a la segunda se le dice qué herramienta usar
        // y con qué tipos, que es lo único que le falta para escribir.
        const notacion = state.diagrama?.notacion ?? input.notation;
        // Los frenos de relectura se cuentan sobre TODA la corrida, no sobre la
        // racha: `bloqueos` lo resetea cualquier rechazo, y la traza real alterna
        // freno → rechazo → freno → rechazo, así que la escalada no llegaba a
        // dispararse nunca y el modelo recibía el mismo texto hasta morir (#331).
        const frenosPrevios = state.pasos.filter((p) => p.tool === "(relectura)").length;
        const recordatorio = (
          frenosPrevios >= 1
            ? [
                // Sin afirmar CUÁNTAS veces: `bloqueos` lo comparten los otros
                // frenos del bucle, y decirle un número falso es darle un dato
                // que no le consta.
                `${veredicto.call.tool} ya no te va a decir nada nuevo, y avisártelo suave no alcanzó.`,
                ordenDeConstruir(notacion),
              ]
            : [
                `Ya leíste ${veredicto.call.tool} y nada de lo que hiciste después pudo cambiarlo.`,
                ultimoError ? `Tu último error fue: ${ultimoError.slice(0, 300)}` : "",
                "Actuá con lo que ya sabés: agregá, corregí o exportá. No vuelvas a leer.",
              ]
        )
          .filter(Boolean)
          .join(" ");
        paso({ type: "observation", content: recordatorio });
        state = applyObservation(
          state,
          { tool: "(relectura)", args: {} },
          { ok: false, texto: recordatorio },
          { neutra: true }
        );
        continue;
      }
    }

    if (veredicto.kind === "ejecutar" && yaEjecutada(state, veredicto.call)) {
      // El modelo olvidó que ya lo hizo: que olvide es esperable, que la app le
      // crea y lo ejecute de nuevo, no (#325).
      const recordatorio = `Eso ya lo hiciste en esta corrida: ${veredicto.call.tool}. Seguí con lo que falta.`;
      paso({ type: "observation", content: recordatorio });
      state = applyObservation(
        state,
        { tool: "(repetida)", args: {} },
        { ok: false, texto: recordatorio },
        { neutra: true }
      );
      continue;
    }

    if (veredicto.kind === "confirmar") {
      state = pendingConfirmation(state, veredicto.call, veredicto.alcance);
      paso({ type: "question", content: veredicto.alcance });
      return {
        reply: state.pregunta?.texto ?? veredicto.alcance,
        steps,
        state,
        pendiente: { call: veredicto.call, alcance: veredicto.alcance },
      };
    }

    state = await ejecutar(veredicto.call, deps, state, paso);
  }

  // Se acabó el tope, pero no el trabajo: en vez de cerrar y obligar a repetir
  // el pedido desde cero, se pregunta con el avance a la vista (#322). Una
  // corrida cancelada por el humano no vuelve a molestar.
  if (!state.cancelada && state.restantes <= 0) {
    const pregunta = preguntaDeContinuar(state);
    paso({ type: "question", content: pregunta.texto });
    return { reply: [summarizeRun(state), "¿Sigo?"].join("\n\n"), steps, state: askUser(state, pregunta) };
  }

  return { reply: await cierre(state, deps, input.allow), steps, state };
}

/** El cierre del agente: su resumen + la comprobación contra la app (#329). */
async function cierre(
  state: BuilderRunState,
  deps: BuilderDeps,
  allow: string[],
  encabezado?: string
): Promise<string> {
  const verificacion = state.pasos.length ? await verificarLienzo(deps, allow) : undefined;
  return [encabezado, summarizeRun(state), verificacion].filter(Boolean).join("\n\n");
}

/**
 * COMPROBACIÓN final contra la app. El agente reportaba su propio log de llamadas
 * —«cambios aplicados»— con el lienzo del humano vacío (#329). Esto pregunta cómo
 * quedó de verdad y lo pega al cierre: la evidencia gana sobre la palabra del
 * modelo. La hace el arnés, no el modelo, así que no gasta pasos ni se puede
 * "olvidar" de hacerla.
 */
export async function verificarLienzo(
  deps: BuilderDeps,
  allow: string[]
): Promise<string | undefined> {
  if (!allow.includes("get_app_state")) return undefined;
  try {
    const r = await deps.callTool("get_app_state", {});
    if (!r.ok) return undefined;
    // Del retrato de la app sólo interesa lo que el humano puede contrastar
    // mirando su pantalla: cuánto hay y qué vistas existen.
    const contenido = /Contenido:[^.]*\./.exec(r.texto)?.[0]?.trim();
    const vistas = /(Vistas custom:[^.]*\.|Sin vistas custom[^.]*\.)/.exec(r.texto)?.[0]?.trim();
    const partes = [contenido, vistas].filter(Boolean).join(" ");
    return partes ? `Verificado en la app — ${partes}` : undefined;
  } catch {
    // Si la comprobación falla, se calla: prometer una verificación que no se
    // hizo sería exactamente el problema que esto viene a arreglar.
    return undefined;
  }
}

async function ejecutar(
  call: BuilderCall,
  deps: BuilderDeps,
  state: BuilderRunState,
  paso: (s: AgentStep) => void
): Promise<BuilderRunState> {
  paso({ type: "action", tool: call.tool, content: `${call.tool}(${JSON.stringify(call.args)})` });
  let obs: { ok: boolean; texto: string };
  try {
    obs = await deps.callTool(call.tool, call.args);
  } catch (e: any) {
    obs = { ok: false, texto: String(e?.message ?? e) };
  }
  // Un rechazo por tipo (contenedor vs elemento) trae los tipos válidos pero no
  // la herramienta correcta: se la agregamos, que es lo único que le falta (#328).
  const pista = obs.ok ? undefined : pistaDeHerramienta(call, obs.texto);
  if (pista) obs = { ...obs, texto: `${obs.texto}\n${pista}` };
  paso({ type: "observation", content: obs.texto.slice(0, 600) });
  return applyObservation(state, call, obs);
}

/** Lo que el arnés sabe de la vista abierta cuando clasifica el pedido. */
export function resumenDeVista(input: BuilderAgentInput) {
  const notation = (input.vista?.notation ?? input.notation) as NotationId | undefined;
  return {
    elementos: cuantosElementos(input.vista?.graph),
    // Los de todas las notaciones de la vista: en una multinotación, listar sólo
    // los de la principal llevaba al modelo a rechazar lo que el humano mezcló.
    tipos: tiposDeNotaciones([notation ?? "", ...(input.vista?.notacionesExtra ?? [])], { includeContainers: true }),
    nombre: input.vista?.nombre,
  };
}

/**
 * DESPACHO POR MODO (015, #339). Antes de gastar una sola inferencia en el bucle
 * ReAct, se mira qué pide el humano:
 *
 *  - `creativo` → una inferencia devuelve el diagrama entero (`runCreative`).
 *  - `editor`   → las consultas resuelven la llamada y se ejecuta UNA.
 *  - `consulta` → se responde conversando; el lienzo no se toca (#800).
 *  - `ambiguo`  → las reglas no alcanzaron: lo desempata el modelo (`intentTask`)
 *                 y, si tampoco decide, se pregunta con opciones. Suponer es cómo
 *                 el agente terminaba creando un diagrama nuevo cuando le pedían
 *                 tocar el que había —o tocándolo cuando sólo le preguntaban—.
 *
 * Devuelve `null` cuando el atajo no aplica: ahí sigue el bucle de siempre. El
 * modo elegido y por qué quedan en la traza (FR-001).
 */
export async function despachar(
  input: BuilderAgentInput,
  deps: BuilderDeps,
  tools: ToolSpec[],
  steps: AgentStep[],
  paso: (s: AgentStep) => void,
  forzado?: Intencion["modo"]
): Promise<BuilderAgentResult | null> {
  if (!input.vista) return null;
  // Pedido de GEOMETRÍA («mejorá los óvalos»): lo resuelve el lienzo, no el
  // modelo. Refinar devolvía la misma estructura y no tocaba nada (#815).
  if (!forzado && pideDisposicion(input.message) && cuantosElementos(input.vista.graph) > 0) {
    return disponer(input, deps, steps, paso, startRun(), 1);
  }
  const resumen = resumenDeVista(input);
  const intencion = classifyIntent(input.message, resumen);
  let modo = forzado ?? intencion.modo;
  paso({ type: "decision", content: `Modo ${modo}: ${forzado ? "lo eligió el humano." : intencion.motivo}` });

  if (modo === "ambiguo") {
    // Las reglas no alcanzaron: una inferencia corta, con la conversación a la
    // vista, antes de frenar al humano con una pregunta que quizá ya contestó.
    try {
      const decidido = await deps.clasificar(
        {
          mensaje: input.message,
          vista: { nombre: resumen.nombre, elementos: resumen.elementos, notation: input.vista.notation },
          historial: input.history,
        },
        { mode: input.mode, provider: input.provider, model: input.model }
      );
      modo = decidido.modo;
      paso({ type: "decision", content: `Modo ${modo}: ${decidido.motivo}` });
    } catch (e: any) {
      paso({ type: "observation", content: `No pude desempatar la intención con el modelo: ${e?.message ?? e}` });
    }
  }

  if (modo === "consulta") return responderConsulta(input, deps, steps, paso);

  const conContenido = cuantosElementos(input.vista.graph) > 0;
  if (modo === "ambiguo") {
    const texto = conContenido
      ? "No me queda claro qué necesitás: ¿te respondo sobre el modelo, ajusto esta vista con lo que dijiste, propongo el diagrama completo o cambio algo puntual?"
      : "No me queda claro qué necesitás: ¿te respondo sobre el modelo, propongo el diagrama completo o cambio algo puntual?";
    return {
      reply: texto,
      steps,
      state: askUser(startRun(), { texto, opciones: opcionesDeModo(conContenido) }),
    };
  }

  // Retroalimentación sobre lo dibujado (#806). Sin nada dibujado no hay qué
  // corregir: es pedir el diagrama.
  if (modo === "refinar") return creativo(input, deps, steps, paso, conContenido);

  if (modo === "creativo") {
    return creativo(input, deps, steps, paso);
  }

  const plan = planEditorCall(intencion, input.vista.graph, input.message, input.vista.nombre);
  if (plan.kind === "sin-plan") {
    // Sin atajo determinista. Sobre una vista con contenido, un cambio que no es
    // UNA operación con nombre y tipo («cambiá la base a Postgres», «agregá una
    // caché entre A y B») se atiende como corrección: el modelo devuelve la
    // vista corregida y se dice qué cambió (#806). Borrar queda afuera: lo
    // destructivo va por el camino que confirma.
    if (conContenido && intencion.accion !== "eliminar" && destinoDe(input.message).kind === "activa") {
      paso({ type: "decision", content: `Modo refinar: ${plan.motivo} Se aplica como corrección sobre la vista.` });
      return creativo(input, deps, steps, paso, true);
    }
    // Lo demás lo atiende el agente de siempre.
    paso({ type: "observation", content: `Sin atajo determinista: ${plan.motivo}` });
    return null;
  }
  if (plan.kind === "pregunta") {
    paso({ type: "question", content: plan.texto });
    return {
      reply: plan.texto,
      steps,
      state: askUser(startRun(), { texto: plan.texto, opciones: plan.opciones }),
    };
  }

  const veredicto = judgeCall(plan.call, {
    tools,
    vistas: input.vistas,
    notation: input.vista.notation,
    notacionesExtra: input.vista.notacionesExtra,
  });
  if (veredicto.kind === "rechazar") {
    paso({ type: "observation", content: veredicto.motivo });
    return null;
  }
  if (veredicto.kind === "confirmar") {
    const state = pendingConfirmation(startRun(), veredicto.call, veredicto.alcance);
    paso({ type: "question", content: veredicto.alcance });
    return {
      reply: state.pregunta?.texto ?? veredicto.alcance,
      steps,
      state,
      pendiente: { call: veredicto.call, alcance: veredicto.alcance },
    };
  }

  const state = await ejecutar(veredicto.call, deps, startRun(), paso);
  return { reply: await cierre(state, deps, input.allow), steps, state };
}

/**
 * Una consulta se RESPONDE (#800): el modelo recibe la vista abierta y la
 * conversación, sin herramientas. No hay estado de corrida que retomar ni nada
 * que deshacer: el lienzo queda como estaba.
 */
async function responderConsulta(
  input: BuilderAgentInput,
  deps: BuilderDeps,
  steps: AgentStep[],
  paso: (s: AgentStep) => void
): Promise<BuilderAgentResult> {
  const vista = input.vista!;
  try {
    const reply = await deps.responder(
      {
        pregunta: input.message,
        vista: { nombre: vista.nombre, notation: vista.notation, diagrama: contextoMermaid(vista) },
        historial: input.history,
        ...(input.documentos?.length ? { documentos: input.documentos } : {}),
      },
      { mode: input.mode, provider: input.provider, model: input.model }
    );
    return { reply: reply || "No obtuve una respuesta del modelo.", steps, state: startRun() };
  } catch (e: any) {
    const reply = `No pude responder: ${e?.message ?? e}`;
    paso({ type: "observation", content: reply });
    return { reply, steps, state: startRun() };
  }
}

/**
 * El modo creativo, con el MCP y el modelo puestos por `deps`. Con `refinar`, el
 * pedido es una corrección sobre la vista abierta: se rehace conservando lo que
 * no se tocó y se aplica directo (#806).
 */
async function creativo(
  input: BuilderAgentInput,
  deps: BuilderDeps,
  steps: AgentStep[],
  paso: (s: AgentStep) => void,
  refinar = false
): Promise<BuilderAgentResult> {
  const vista = input.vista!;
  // «una nueva vista» va a una pestaña nueva (#431), con un nombre que no choque.
  const leido = destinoDe(input.message);
  const destino =
    leido.kind === "nueva"
      ? { ...leido, nombre: nombreLibre(leido.nombre, input.vistas.map((v) => v.name)) }
      : leido;
  const r: CreativeResult = await runCreative(
    {
      pedido: input.message,
      vista,
      destino,
      ...(refinar ? { refinar: { historial: input.history } } : {}),
      ...(input.documentos?.length ? { documentos: input.documentos } : {}),
      ocupados: input.vistas.map((v) => v.name),
    },
    {
      generar: (i) =>
        deps.generarDiagrama(i, { mode: input.mode, provider: input.provider, model: input.model }),
      refinar: (i) =>
        deps.refinarDiagrama(i, { mode: input.mode, provider: input.provider, model: input.model }),
      // Una corrección que reemplaza piezas las quita a propósito: sin el permiso,
      // `set_view_graph` rechaza el grafo para no perder nada por accidente.
      aplicar: async (graph, view, opts) =>
        deps.callTool("set_view_graph", {
          graph: JSON.stringify(graph),
          view,
          ...(opts?.quita ? { allowRemovals: true } : {}),
        }),
      crear: async (viewName, graph, opts) =>
        deps.callTool("export_as_view", {
          viewName,
          graph: JSON.stringify(graph),
          notation: vista.notation,
          // Las de detalle se abren sin activarse: el humano sigue en la panorámica (#824).
          ...(opts?.enSegundoPlano ? { background: true } : {}),
        }),
      verificar: () => verificarLienzo(deps, input.allow),
    }
  );

  if (r.kind === "confirmar") {
    // Pisar una vista con contenido lo decide el humano (§P10, FR-012). La
    // propuesta viaja en la llamada pendiente: si dice que sí, se publica sin
    // volver a pedírsela al modelo.
    const call: BuilderCall = {
      tool: "set_view_graph",
      args: {
        graph: JSON.stringify(r.graph),
        view: r.vista,
        // El humano aceptó que esto REEMPLAZA la vista: quitar lo que había es lo
        // que aprobó. Sin el permiso, `set_view_graph` lo rechazaba y el «sí»
        // terminaba en «Sin cambios» (#824).
        allowRemovals: true,
        // Las vistas de detalle viajan con la confirmación y se crean si dice que
        // sí (#824). No es un argumento de la herramienta: se separa antes.
        ...(r.detalles?.length ? { detalles: JSON.stringify(r.detalles) } : {}),
      },
    };
    const state = pendingConfirmation(startRun(), call, r.texto);
    paso({ type: "question", content: r.texto });
    return { reply: state.pregunta?.texto ?? r.texto, steps, state, pendiente: { call, alcance: r.texto } };
  }

  if (r.kind === "error") {
    paso({ type: "observation", content: r.reply });
    return { reply: r.reply, steps, state: startRun() };
  }

  const publicada: BuilderCall = r.nueva
    ? { tool: "export_as_view", args: { viewName: r.vista } }
    : { tool: "set_view_graph", args: { view: r.vista } };
  paso({
    type: "action",
    tool: publicada.tool,
    content: r.cambios
      ? `Corrección aplicada en "${r.vista}".`
      : `Diagrama publicado en ${r.nueva ? "la pestaña nueva " : ""}"${r.vista}".`,
  });
  let state = applyObservation(startRun(), publicada, { ok: true, texto: r.reply });
  // Cada vista de detalle queda en la traza como pestaña creada: así «Deshacer»
  // también la quita (#824).
  for (const d of r.detalles ?? []) {
    const creada: BuilderCall = { tool: "export_as_view", args: { viewName: d.vista } };
    if (d.ok) paso({ type: "action", tool: creada.tool, content: `Vista de detalle "${d.vista}".` });
    state = applyObservation(state, creada, { ok: d.ok, texto: d.texto });
  }
  return { reply: r.reply, steps, state };
}

export async function runBuilderAgent(pedido: BuilderAgentInput): Promise<BuilderAgentResult> {
  const deps: BuilderDeps = { ...defaultBuilderDeps, ...pedido.deps };
  const steps: AgentStep[] = [];
  const motor = conMotor(pedido, deps, steps, startRun());
  if ("bloqueo" in motor) return motor.bloqueo;
  const input = motor.input;
  let tools: ToolSpec[];
  try {
    tools = await deps.listTools();
  } catch (e: any) {
    return {
      reply: `No pude hablar con el MCP de la app: ${e?.message ?? e}`,
      steps,
      state: startRun(),
    };
  }
  const paso = (s: AgentStep) => {
    steps.push(s);
    input.onStep?.(s);
  };
  const atajo = await despachar(input, deps, tools, steps, paso);
  if (atajo) return conDeshacer(atajo, respaldoDe(input));

  return conDeshacer(await bucle(input, deps, tools, startRun(), steps), respaldoDe(input));
}

/** Retoma una corrida detenida en una confirmación, con la respuesta del humano. */
export async function resumeBuilderAgent(
  pedido: BuilderAgentInput,
  estado: BuilderRunState,
  aceptada: boolean
): Promise<BuilderAgentResult> {
  const deps: BuilderDeps = { ...defaultBuilderDeps, ...pedido.deps };
  const steps: AgentStep[] = [];
  const motor = conMotor(pedido, deps, steps, estado);
  if ("bloqueo" in motor) return motor.bloqueo;
  const input = motor.input;
  const respaldo = estado.respaldo ?? respaldoDe(input);
  const tools = await deps.listTools();
  const { state, ejecutar: pedida } = resolveConfirmation(estado, aceptada);

  let siguiente = state;
  if (pedida) {
    const paso = (s: AgentStep) => {
      steps.push(s);
      input.onStep?.(s);
    };
    // Las vistas de detalle del creativo viajan en la llamada (#824): se separan
    // antes de llamar a la herramienta, que no las conoce, y se crean después.
    const { detalles: detallesJson, ...args } = pedida.args as Record<string, unknown>;
    siguiente = await ejecutar({ ...pedida, args }, deps, state, paso);
    // Publicar el diagrama del modo creativo TERMINA la tarea: seguir el bucle
    // sería pedirle al modelo un turno para decir que ya está (015).
    if (pedida.tool === "set_view_graph") {
      const ultimo = siguiente.pasos[siguiente.pasos.length - 1];
      let extra = "";
      if (typeof detallesJson === "string" && ultimo?.ok) {
        const pendientes = JSON.parse(detallesJson) as DetallePendiente[];
        const notation = input.vista?.notation;
        const creados = await crearDetalles(pendientes, {
          crear: (viewName, graph) =>
            deps.callTool("export_as_view", { viewName, graph: JSON.stringify(graph), notation, background: true }),
        });
        for (const d of creados) {
          const creada: BuilderCall = { tool: "export_as_view", args: { viewName: d.vista } };
          if (d.ok) paso({ type: "action", tool: creada.tool, content: `Vista de detalle "${d.vista}".` });
          siguiente = applyObservation(siguiente, creada, { ok: d.ok, texto: d.texto });
        }
        extra = resumenDeDetalles(creados);
      }
      const reply = [await cierre(siguiente, deps, input.allow), extra].filter(Boolean).join("\n\n");
      return conDeshacer({ reply, steps, state: siguiente }, respaldo);
    }
  }
  // Un "no" no cancela la corrida: el agente puede seguir por otro camino. Lo que
  // no puede es volver a intentar lo mismo, y eso lo ve en la traza.
  return conDeshacer(await bucle(input, deps, tools, siguiente, steps), respaldo);
}

/**
 * La respuesta del humano a una pregunta con opciones. Si la pregunta era la
 * confirmación de un destructivo, «sí» ejecuta la llamada guardada; si era una
 * pregunta cualquiera, la elección entra como contexto del próximo turno.
 */
export async function answerBuilderAgent(
  pedido: BuilderAgentInput,
  estado: BuilderRunState,
  opcionId: string
): Promise<BuilderAgentResult> {
  const pregunta = estado.pregunta;
  if (pregunta?.call) return resumeBuilderAgent(pedido, estado, opcionId === "si");

  const deps: BuilderDeps = { ...defaultBuilderDeps, ...pedido.deps };
  const steps: AgentStep[] = [];
  const { state, eleccion } = answerUser(estado, opcionId);
  // Opción inventada o pregunta ya respondida: no se sigue a ciegas.
  if (!eleccion) return { reply: pregunta?.texto ?? summarizeRun(state), steps, state };

  const paso = (s: AgentStep) => {
    steps.push(s);
    pedido.onStep?.(s);
  };
  paso({ type: "decision", content: eleccion.label });
  if (state.cancelada) return { reply: summarizeRun(state), steps, state };

  // Deshacer no piensa: repone lo guardado, sin modelo de por medio (#666). Se
  // reconoce por `accion`, que sólo pone el arnés: un id lo puede inventar el modelo.
  if (eleccion.accion === "deshacer") return deshacer(estado, deps, steps, paso);
  if (eleccion.accion === "seguir-disposicion") {
    const ronda = (estado.disposicion?.ronda ?? 1) + 1;
    return conDeshacer(await disponer(pedido, deps, steps, paso, state, ronda), estado.respaldo);
  }
  if (eleccion.accion === "conservar") {
    return { reply: "Listo: el lienzo queda como lo dejó la corrida.", steps, state: { ...state, respaldo: undefined } };
  }

  const motor = conMotor(pedido, deps, steps, state);
  if ("bloqueo" in motor) return motor.bloqueo;
  const input = motor.input;
  const respaldo = estado.respaldo ?? respaldoDe(input);

  const tools = await deps.listTools();

  // «Seguir»: la misma corrida con el presupuesto renovado. No se le reinyecta la
  // pregunta al modelo —no le aporta nada saber que el humano le dio más cuerda—.
  if (eleccion.id === "seguir") {
    return conDeshacer(await bucle(input, deps, tools, extendRun(state), steps), respaldo);
  }
  // El humano eligió el modo: se despacha con ese, sin volver a preguntarlo (015).
  if (eleccion.id === "creativo" || eleccion.id === "editor" || eleccion.id === "consulta" || eleccion.id === "refinar") {
    const atajo = await despachar(input, deps, tools, steps, paso, eleccion.id);
    if (atajo) return conDeshacer(atajo, respaldo);
  }
  // La elección viaja en el pedido: es la respuesta a lo que el agente preguntó.
  const conRespuesta = {
    ...input,
    message: `${input.message}\n\n[Respuesta del humano a «${pregunta?.texto ?? ""}»: ${eleccion.label}]`,
  };
  return conDeshacer(await bucle(conRespuesta, deps, tools, state, steps), respaldo);
}

/**
 * El agente de DISPOSICIÓN (031). Un pedido de geometría no lo resuelve el
 * modelo —refinar devuelve la misma estructura—: lo resuelve el lienzo, que
 * prueba hipótesis, las mide y adopta lo que baja los cruces. Cada hipótesis
 * cerrada es un paso del razonamiento; al final el humano acepta, pide otra
 * ronda o deshace.
 */
async function disponer(
  input: BuilderAgentInput,
  deps: BuilderDeps,
  steps: AgentStep[],
  paso: (s: AgentStep) => void,
  estado: BuilderRunState,
  ronda: number
): Promise<BuilderAgentResult> {
  const trazo = ronda === 1 ? pideTrazo(input.message) : null;
  if (trazo) {
    paso({ type: "decision", content: "Modo disposición: pide un trazo para las relaciones; lo aplica el lienzo, sin el modelo." });
    const state = await ejecutar({ tool: "arrange_view", args: { routing: trazo } }, deps, estado, paso);
    const ultimo = state.pasos[state.pasos.length - 1];
    const texto = ultimo.texto.replace(/^✅\s*/, "");
    return { reply: ultimo.ok ? texto : `No pude cambiar el trazo: ${texto}`, steps, state };
  }

  paso({
    type: "decision",
    content:
      ronda === 1
        ? "Modo disposición: es un pedido de geometría. La IA revisa el lienzo; pruebo disposiciones, orden de grupos, movimientos de cajas y trazo en varias simulaciones, mido cada hipótesis con lo que ve una persona y me quedo con lo que mejora."
        : `Modo disposición, ronda ${ronda}: sigo desde la disposición actual con movimientos más amplios.`,
  });

  // El orden de grupos lo sugiere la IA (sólo nombres); la medida decide si sirve.
  let laneOrder: string[] | undefined;
  const graph = input.vista?.graph;
  if (ronda === 1 && graph && deps.sugerirOrden) {
    const bandas = laneNames(graph);
    if (bandas.length >= 2) {
      try {
        laneOrder = await deps.sugerirOrden(
          { bandas, resumen: laneSummary(graph), notation: input.vista?.notation },
          { mode: input.mode, provider: input.provider, model: input.model }
        );
        paso({ type: "observation", content: `La IA sugiere leer los grupos así: ${laneOrder.join(" → ")}. Lo pruebo como una hipótesis más.` });
      } catch (e: any) {
        paso({ type: "observation", content: `Sigo sin el orden de grupos: ${e?.message ?? e}` });
      }
    }
  }

  // La revisión del modelo: mira lo que se ve y propone movimientos como una
  // persona. Cada ronda, sobre el lienzo actual; la medida decide (#835).
  let proposals: Propuesta[] | undefined;
  if (graph && deps.revisarDisposicion) {
    const notation = (input.vista?.notation ?? "ddd") as NotationId;
    try {
      const modelo = conTamanos(fromGraphData(graph, notation), notation);
      proposals = await deps.revisarDisposicion(
        { informe: informeVisual(modelo), cajas: cajasMovibles(modelo), notation },
        { mode: input.mode, provider: input.provider, model: input.model }
      );
      paso({
        type: "observation",
        content: proposals.length
          ? `La IA revisó el lienzo y propone: ${proposals.map((p) => `mover «${p.mover}» junto a «${p.juntoA}»`).join("; ")}. Las simulo con y sin esas propuestas.`
          : "La IA revisó el lienzo y no propuso movimientos que pueda probar.",
      });
    } catch (e: any) {
      paso({ type: "observation", content: `Sigo sin la revisión de la IA: ${e?.message ?? e}` });
    }
  }

  const call: BuilderCall = {
    tool: "arrange_view",
    args: {
      depth: "design",
      round: ronda,
      ...(laneOrder?.length ? { laneOrder } : {}),
      ...(proposals?.length ? { proposals } : {}),
    },
  };
  paso({ type: "action", tool: call.tool, content: `${call.tool}(${JSON.stringify(call.args)})` });
  let obs: { ok: boolean; texto: string };
  try {
    obs = await deps.callTool(call.tool, call.args);
  } catch (e: any) {
    obs = { ok: false, texto: String(e?.message ?? e) };
  }
  if (!obs.ok) {
    paso({ type: "observation", content: obs.texto.slice(0, 600) });
    return { reply: `No pude diseñar la disposición: ${obs.texto}`, steps, state: applyObservation(estado, call, obs) };
  }
  // Una hipótesis por paso: el informe entero no entra en una observación.
  const [cabeza, ...hipotesis] = obs.texto.replace(/^✅\s*/, "").split("\n");
  paso({ type: "observation", content: cabeza });
  for (const h of hipotesis) paso({ type: "observation", content: h });

  const mejoro = cabeza.startsWith("Diseñé");
  // Sin mejora en la primera ronda no hubo cambio: nada que aceptar ni deshacer.
  if (!mejoro && ronda === 1) return { reply: cabeza, steps, state: estado };
  const state = { ...applyObservation(estado, call, obs), disposicion: { ronda } };
  const opciones: BuilderOption[] = [
    { id: "aceptar", label: "Aceptar", accion: "conservar" },
    ...(mejoro
      ? [{ id: "seguir-disposicion", label: "Seguir mejorando", accion: "seguir-disposicion" as const, detalle: "Otra ronda más profunda desde esta disposición." }]
      : []),
    { id: "deshacer", label: "Deshacer", accion: "deshacer", detalle: "Vuelve exacto a la geometría de antes." },
  ];
  const reply = mejoro
    ? `${cabeza}\n\nEn el razonamiento está cada hipótesis que probé y por qué la adopté o la descarté.`
    : `${cabeza}\n\nEsta es la mejor disposición que encuentro con estos movimientos.`;
  return { reply, steps, state: askUser(state, { texto: mejoro ? "¿Te sirve así?" : "¿Lo dejo así?", opciones }) };
}

/** Repone la vista abierta y quita las pestañas creadas, según el respaldo. */
async function deshacer(
  estado: BuilderRunState,
  deps: BuilderDeps,
  steps: AgentStep[],
  paso: (s: AgentStep) => void
): Promise<BuilderAgentResult> {
  let state: BuilderRunState = { ...estado, pregunta: undefined };
  const plan = planDeshacer(estado);
  for (const call of plan) state = await ejecutar(call, deps, state, paso);
  const fallidas = state.pasos.slice(estado.pasos.length).filter((p) => !p.ok);
  const fuera = fueraDelDeshacer(estado);
  const pendiente = fuera.length ? `\n\nNo lo puedo revertir: ${fuera.join("; ")}.` : "";
  if (fallidas.length) {
    // Falló a medias: el respaldo sigue a bordo y la opción vuelve a estar.
    const reply = `No pude deshacer todo:\n${fallidas.map((p) => `- ${p.tool}: ${p.texto.slice(0, 200)}`).join("\n")}${pendiente}`;
    return { reply, steps, state: askUser({ ...estado, pregunta: undefined }, preguntaDeDeshacer()) };
  }
  const reply = plan.length
    ? `Listo: deshice lo que publicó la corrida.${pendiente}`
    : `No había nada que pudiera reponer.${pendiente}`;
  return { reply, steps, state: { ...state, respaldo: undefined } };
}
