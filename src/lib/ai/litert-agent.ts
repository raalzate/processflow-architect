/**
 * @fileOverview Agente ReAct LOCAL en el RENDERER, sobre LiteRT-LM (WebGPU).
 *
 * Reemplaza al flujo genkit `reactAgent` (que corría en main sobre ONNX). Aquí el
 * modelo vive en el renderer (litert-engine) y el bucle Razonamiento→Acción se
 * ejecuta en JS: el modelo emite UNA acción JSON por turno; ejecutamos la
 * herramienta (generar documento/diagrama como artefacto) y le devolvemos la
 * observación, hasta que responde con {"final": "..."}.
 *
 * NO edita el lienzo: solo lee contexto (graphData/vistas/artefactos) y produce
 * artefactos (markdown / mermaid).
 */

import { litertGenerate, createLitertConversation } from "./litert-engine";
import type { AgentMotor } from "./agent-motor";
import { safeGraphToToon, TOON_LEGEND } from "./graph-toon";
import { construirConocimiento } from "../ontology/conocimiento";
import { contextoParaIA, focoDeTexto, LEYENDA_CONOCIMIENTO } from "../ontology/context";
import type { GraphData } from "../types";
import { sanitizeId } from "@/lib/mermaid-diagram";
import { getNotation, DEFAULT_NOTATION_ID } from "@/lib/notations";
import {
  getDefinition,
  documentDefinitions,
  diagramDefinitions,
} from "@/lib/artifacts/registry";
import { artifactRequestDirective, resolveArtifactRequest } from "@/lib/artifacts/request";
import { textoDelModelo } from "./pause-summary";
import type { AgentHint, AgentPause, AgentRunState, AgentStep } from "@/lib/agent-types";
import { formatInventory, listViews, sourceInventory, type Catalog } from "./agent-retrieval";
import {
  applyToolCall,
  approvePlan,
  adjustPlan,
  answerQuestion,
  cancelRun,
  consolidationPrompt,
  coverageOf,
  isCancelled,
  mustConsolidate,
  needsPlan,
  registerPlan,
  fallbackPlan,
  registerQuestion,
  startRun,
  budgetFromWindow,
  memoryBlock,
  hasCitations,
  looksLikeNodeDump,
  stripInvalidCitations,
  validateCitations,
  READ_TOOLS,
  RUN_BUDGET,
  MAX_RECHAZOS_POR_COBERTURA,
  type ToolCall,
} from "./agent-run";

export interface AgentArtifactOut {
  kind: string;
  render: "markdown" | "mermaid";
  title: string;
  payload: { markdown: string } | { code: string };
}
/** Paso de la traza. Los tipos los declara `AgentStepSchema` (agent-types). */
export type AgentStepOut = AgentStep;

export type { AgentHint };

export interface LitertAgentResult {
  reply: string;
  artifacts: AgentArtifactOut[];
  steps: AgentStepOut[];
  /**
   * Corrida del agente. Con `pause` presente, el turno quedó ESPERANDO al humano
   * (plan por aprobar o pregunta por responder) y se reanuda con
   * `resumeLitertAgent`. Ausente = el turno cerró como siempre.
   */
  run?: AgentRunState;
  /** Causa accionable del cierre en vacío. Ausente = no hay nada que ofrecer. */
  hint?: AgentHint;
}

/** El motor local: conversación viva del engine (reusa el contexto ya procesado). */
const motorLocal = (modelFile: string): AgentMotor => ({
  generate: (messages) => litertGenerate(modelFile, messages),
  conversation: (system) => createLitertConversation(modelFile, system),
});

/** Con qué razona esta corrida: el motor que pasó la app o, sin él, el local. */
const motorDe = (input: LitertAgentInput): AgentMotor => input.motor ?? motorLocal(input.modelFile);

export interface LitertAgentInput {
  modelFile: string;
  /**
   * Motor de esta corrida (feature 030). Ausente = LiteRT local. En modo «Arnés»
   * la app pasa uno que genera con el CLI del usuario (`agent-motor.ts`).
   */
  motor?: AgentMotor;
  message: string;
  history?: { role: "user" | "assistant"; content: string }[];
  graphData?: any;
  views?: { name: string; kind: string; notation?: string }[];
  /**
   * Notaciones (ddd/bpmn/c4/uml) relevantes al turno — típicamente las de las
   * vistas inyectadas en el chat. Determinan el MARCO de razonamiento: se inyecta
   * la `aiGuidance` de cada una en la persona. Vacío/ausente → DDD por defecto.
   */
  notations?: string[];
  contextArtifacts?: { kind: string; title: string; content: string }[];
  /** Texto extraído de adjuntos (PDF/imagen/texto) como fuente de contexto. */
  documents?: { name: string; text: string }[];
  /** System/persona base (de Configuraciones). */
  systemPrompt?: string;
  /**
   * Artefacto pedido EXPLÍCITAMENTE por el usuario (menú «+» del chat). Cuando
   * viene, se saltea el gate de intención: «Identifica riesgos y restricciones»
   * no tiene verbo de generación y terminaba en pura conversación.
   */
  requestedKind?: string;
  /**
   * Catálogo de vistas para las herramientas de LECTURA. Con catálogo, el agente
   * recupera el contexto por partes (explorar → plan → consolidar); sin catálogo
   * se comporta como antes (un solo paquete de contexto), que es lo que necesitan
   * los llamadores viejos y las pruebas del bucle clásico.
   */
  catalog?: Catalog;
  /** Corrida en curso (reanudación tras una decisión del humano). */
  run?: AgentRunState;
  /** Presupuesto de contexto de la corrida, en caracteres. */
  budget?: number;
  /** Ventana del modelo (Ajustes → «Máx. tokens»): acota el system y el presupuesto. */
  maxTokens?: number;
  /**
   * Progreso EN VIVO: se llama con cada paso apenas ocurre. Sin esto el chat
   * mostraba una burbuja vacía durante toda la exploración (cada turno del modelo
   * local tarda) y no había forma de saber si leía, planificaba o estaba colgado.
   */
  onStep?: (step: AgentStepOut) => void;
  /**
   * Callback de streaming: recibe fragmentos del texto de la respuesta FINAL a
   * medida que el modelo la genera (ya desenvuelto del JSON `{"final":"..."}`).
   * Los turnos de herramienta (sin `final`) no emiten nada aquí.
   */
  onReplyToken?: (chunk: string) => void;
}

const clamp = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);

function stripFence(raw: string): string {
  const m = raw.match(/```(?:mermaid)?\s*([\s\S]*?)```/i);
  return (m ? m[1] : raw).trim();
}

/** Quita comas colgantes (",}" / ",]") que los LLM suelen producir. */
function stripTrailingCommas(s: string): string {
  return s.replace(/,(\s*[}\]])/g, "$1");
}

/**
 * Escapa las comillas que el modelo dejó SUELTAS dentro de un string, y los
 * saltos de línea crudos. Es EL fallo repetido del modelo local: escribe
 * `{"thought":"la vista "Ventas" no aplica","action":...}` y `JSON.parse` muere
 * con cualquier forma de turno (plan, question, args), no sólo con las que el
 * rescate por clave sabía reconstruir — por eso el bucle moría con «formato
 * inválido tres veces» al pedir una propuesta técnica (el turno del plan es el
 * más largo y el que más comillas trae).
 *
 * Regla: una comilla dentro de un string CIERRA el string sólo si lo que sigue
 * (salteando espacios) es `,` `:` `}` `]` o el fin del texto; si no, se escapa.
 */
export function escapeStrayQuotes(raw: string): string {
  if (!raw) return raw;
  let out = "";
  let inString = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (!inString) {
      out += ch;
      if (ch === '"') inString = true;
      continue;
    }
    if (ch === "\\") {
      out += ch + (raw[i + 1] ?? ""); // par de escape: pasa tal cual
      i++;
      continue;
    }
    // Saltos y tabs crudos dentro de un string: JSON no los admite literales.
    if (ch === "\n" || ch === "\r") {
      out += "\\n";
      continue;
    }
    if (ch === "\t") {
      out += "\\t";
      continue;
    }
    if (ch === '"') {
      const siguiente = raw.slice(i + 1).match(/^\s*(\S)/)?.[1];
      if (siguiente === undefined || [",", ":", "}", "]"].includes(siguiente)) {
        out += ch; // cierra el string
        inString = false;
      } else {
        out += '\\"'; // comilla suelta del modelo
      }
      continue;
    }
    out += ch;
  }
  return out;
}

/** Extrae un objeto JSON de un texto (tolerante a prosa, fences y comas colgantes). */
function parseJson(text: string): any {
  if (!text) return null;
  const candidates = [text, text.match(/[[{][\s\S]*[\]}]/)?.[0] ?? ""];
  for (const c of candidates) {
    if (!c) continue;
    // El saneado va último: primero se intenta el texto tal cual (si ya es JSON
    // válido, tocarlo sólo puede empeorarlo).
    for (const variant of [c, stripTrailingCommas(c), escapeStrayQuotes(c), stripTrailingCommas(escapeStrayQuotes(c))]) {
      try {
        return JSON.parse(variant);
      } catch {
        /* prueba la siguiente variante */
      }
    }
  }
  return null;
}

/**
 * Claves con las que un modelo local nombra su respuesta cuando ignora el
 * contrato `{"thought","final"}`. Gemma devuelve seguido `{"response":"…"}`, y
 * sin esta lista el turno caía al crudo: el usuario veía el JSON envuelto (una
 * caja de código con `{ "response": "…" }`) en vez de la respuesta.
 */
export const CLAVES_DE_RESPUESTA = [
  "final",
  "respuesta",
  "response",
  "answer",
  "reply",
  "message",
  "text",
  "content",
  "output",
] as const;

/** Primer valor de texto útil del objeto, probando las claves conocidas en orden. */
function campoDeRespuesta(parsed: Record<string, unknown>): string | null {
  for (const clave of CLAVES_DE_RESPUESTA) {
    const v = parsed[clave];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/**
 * Prosa que el modelo escribió FUERA del objeto JSON (antes o después). Cuando el
 * turno viene off-contract suele traer la mitad de la explicación acá; tirarla
 * dejaba respuestas mutiladas.
 */
function prosaFueraDelJson(raw: string): string {
  const m = raw.match(/[[{][\s\S]*[\]}]/);
  if (!m || m.index === undefined) return "";
  const fuera = (raw.slice(0, m.index) + "\n" + raw.slice(m.index + m[0].length))
    // Restos de un fence que envolvía el JSON: no son prosa.
    .replace(/```(?:json)?/gi, "")
    .trim();
  return fuera;
}

/**
 * Respuesta a mostrar cuando el turno NO respeta el contrato: se toma el campo de
 * texto que traiga el objeto (`response`, `answer`, …) y se le une la prosa que
 * quedó fuera del JSON. Sólo si no hay nada de eso se cae al crudo — que es lo
 * que el usuario veía siempre antes.
 */
export function salvageReply(raw: string, parsed: unknown): string {
  const obj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  const campo = obj ? campoDeRespuesta(obj) : null;
  const fuera = prosaFueraDelJson(raw);
  const partes = [campo, fuera && fuera !== campo ? fuera : ""].filter(Boolean) as string[];
  const rescatado = partes.join("\n\n").trim();
  if (rescatado) return rescatado;
  // Nada rescatable. El crudo es mejor que el vacío SÓLO si no es protocolo: un
  // `{"final":""}` se imprimía tal cual en el chat (#358). Vacío deja que el
  // cierre del bucle cuente lo que de verdad pasó.
  return looksLikeProtocol(raw) ? "" : raw.trim();
}

/**
 * ¿La respuesta se degeneró? Con un modelo local chico, el turno de cierre a veces
 * sale como un JSON ajeno al protocolo o directamente en otro alfabeto (pasó: un
 * `{"description": …, "status": "تم"}` impreso en el chat después de generar bien
 * el artefacto). No se puede evitar que el modelo divague; sí evitar mostrarlo.
 */
export function looksDegenerate(text: string): boolean {
  const t = (text || "").trim();
  if (!t) return true;
  // Sin letras no hay respuesta: el rescate de un turno roto puede devolver «…».
  if ((t.match(/\p{L}/gu) ?? []).length < 3) return true;
  // Un objeto JSON que no habla el protocolo no es una respuesta para el humano.
  if (/^\{[\s\S]*\}$/.test(t) && !looksLikeProtocol(t)) return true;
  // Alfabeto ajeno: se cuenta lo que NO es latino, número, puntuación ni espacio.
  const total = [...t].length;
  const ajenos = [...t].filter((c) => !/[\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(c)).length;
  return total > 20 && ajenos / total > 0.15;
}

/**
 * Claves del protocolo: si el crudo trae una, es un turno de protocolo, no prosa.
 * `thought` cuenta: un turno que la ventana cortó a mitad del razonamiento sólo
 * alcanzó a escribir esa clave, y sin ella se imprimía en el chat (#601).
 */
const CLAVES_PROTOCOLO = ["thought", "action", "plan", "question", "final"] as const;

/**
 * ¿El turno intentaba hablar el protocolo? Se decide por la presencia de sus
 * claves, no por si el JSON parsea: un turno de protocolo roto NUNCA se le muestra
 * al usuario (era el bug: el chat imprimía `{"thought":…,"action":"read_view"…}`).
 */
export function looksLikeProtocol(raw: string): boolean {
  return CLAVES_PROTOCOLO.some((k) => new RegExp(`"${k}"\\s*:`).test(raw));
}

/**
 * ¿El turno es un objeto JSON que quedó SIN CERRAR? Cuando se llena la ventana a
 * mitad de una respuesta, LiteRT corta el stream en silencio (no lanza «Too many
 * tokens»): el turno llega truncado y no hay error que atrapar (#601). Se cuentan
 * llaves y corchetes fuera de los strings; si al final queda alguno abierto, el
 * objeto se cortó. Reintentar contra una ventana llena no arregla nada.
 */
export function esObjetoSinCerrar(raw: string): boolean {
  const inicio = (raw || "").search(/[{[]/);
  if (inicio < 0) return false;
  let profundidad = 0;
  let enString = false;
  for (let i = inicio; i < raw.length; i++) {
    const ch = raw[i];
    if (enString) {
      if (ch === "\\") i++;
      else if (ch === '"') enString = false;
      continue;
    }
    if (ch === '"') enString = true;
    else if (ch === "{" || ch === "[") profundidad++;
    else if (ch === "}" || ch === "]") {
      profundidad--;
      if (profundidad === 0) return false; // el objeto cerró: lo que siga es prosa
    }
  }
  return profundidad > 0;
}

/**
 * Rescata un turno de protocolo cuyo JSON no parsea. El fallo real y repetido del
 * modelo local es escribir COMILLAS SIN ESCAPAR dentro de un string:
 * `{"thought":"… (ej. "Publica productos", "Busca") …","action":"read_view",…}`.
 * `JSON.parse` muere y antes se caía a mostrar el crudo, con dos consecuencias:
 * el usuario veía el protocolo y la corrida se cortaba en seco.
 *
 * No intenta arreglar el JSON (eso es adivinar): extrae los campos que importan
 * con límites que no dependen del contenido de los strings.
 */
export function repairProtocolJson(raw: string): Record<string, unknown> | null {
  if (!raw || !looksLikeProtocol(raw)) return null;
  const out: Record<string, unknown> = {};

  // `thought`: hasta la próxima clave del protocolo (el contenido puede traer
  // comillas sueltas, así que el corte lo marca la clave siguiente).
  const th = raw.match(/"thought"\s*:\s*"([\s\S]*?)"\s*,\s*"(?:action|plan|question|final)"\s*:/);
  if (th) out.thought = th[1].replace(/\\n/g, "\n").trim();

  const act = raw.match(/"action"\s*:\s*"([^"]+)"/);
  if (act) out.action = act[1];

  // `args`: el objeto balanceado que sigue a la clave.
  const argsIdx = raw.search(/"args"\s*:\s*\{/);
  if (argsIdx >= 0) {
    const start = raw.indexOf("{", raw.indexOf(":", argsIdx));
    let depth = 0;
    for (let i = start; i < raw.length; i++) {
      if (raw[i] === "{") depth++;
      else if (raw[i] === "}") {
        depth--;
        if (depth === 0) {
          const bloque = raw.slice(start, i + 1);
          try {
            out.args = JSON.parse(bloque);
          } catch {
            // Args con comillas sueltas: se rescatan los pares simples.
            const pares: Record<string, string> = {};
            for (const m of bloque.matchAll(/"(\w+)"\s*:\s*"([^"]*)"/g)) pares[m[1]] = m[2];
            out.args = pares;
          }
          break;
        }
      }
    }
  }

  const fin = extractField(raw, "final");
  if (fin != null) out.final = fin;

  return Object.keys(out).some((k) => k !== "thought") ? out : null;
}

/**
 * Fallback robusto: extrae el valor de "final" (o "thought") aunque el JSON esté
 * malformado (p.ej. coma colgante + `"}`). Devuelve la cadena desescapada o null.
 */
function extractField(raw: string, field: "final" | "thought"): string | null {
  const m = raw.match(new RegExp(`"${field}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`));
  if (!m) return null;
  try {
    return JSON.parse(`"${m[1]}"`); // desescapa \n, \" , etc.
  } catch {
    return m[1];
  }
}

/**
 * Extractor incremental del campo `final` sobre un stream de tokens crudos.
 *
 * El modelo emite JSON envuelto (`{"thought":"...","final":"<texto>"}`), así que
 * los tokens crudos no sirven para mostrar al usuario. Este extractor acumula el
 * buffer y, en cuanto ve la apertura `"final":"`, va emitiendo SOLO los caracteres
 * nuevos del valor (desescapados) por `emit`. Si el turno no trae `final` (es una
 * acción de herramienta), nunca emite. Es stateful pero puro (sin IO): se crea uno
 * por turno. Devuelve la función que consume cada chunk.
 */
export function makeFinalStreamer(emit: (chunk: string) => void): (chunk: string) => void {
  let buf = "";
  let start = -1; // índice en buf del primer char del valor (tras la comilla de apertura)
  let emitted = 0; // nº de chars ya emitidos del valor desescapado
  return (chunk: string) => {
    buf += chunk;
    if (start < 0) {
      // También las claves off-contract con las que el modelo nombra su respuesta
      // (`response`, `answer`…): sin esto el turno no streameaba nada y la
      // respuesta aparecía de golpe al final. Se excluyen las genéricas
      // (`text`, `content`, `message`) porque pueden ser argumentos de una
      // herramienta y arrancarían un streaming que no es la respuesta.
      const m = buf.match(/"(?:final|respuesta|response|answer|reply)"\s*:\s*"/);
      if (!m) return;
      start = m.index! + m[0].length;
    }
    // Recorta el valor hasta la primera comilla NO escapada (fin del string JSON).
    const rest = buf.slice(start);
    let end = -1;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '"' && rest[i - 1] !== "\\") {
        end = i;
        break;
      }
    }
    const rawVal = end < 0 ? rest : rest.slice(0, end);
    // Desescapa (\n, \", \\…). Un escape a medias al final rompe JSON.parse →
    // esperamos al próximo chunk (no emitimos parcial roto).
    let decoded: string;
    try {
      decoded = JSON.parse('"' + rawVal + '"');
    } catch {
      return;
    }
    if (decoded.length > emitted) {
      emit(decoded.slice(emitted));
      emitted = decoded.length;
    }
  };
}

/**
 * ¿El mensaje pide GENERAR un artefacto (documento/diagrama)? El modelo local es
 * demasiado ansioso con las herramientas y produce artefactos aunque el usuario
 * solo pregunte. Este gate determinista decide la ruta: si NO hay intención de
 * generar, se conversa (prosa) sin exponer herramientas → no hay artefactos por
 * accidente y el prefill es menor. Sesga a conversar: exige un VERBO que pida
 * crear. Antes bastaba con nombrar un artefacto y «¿De qué se trata la
 * propuesta?» terminaba en un plan para generar una síntesis: nombrar no es pedir.
 * Una pregunta sólo dispara si es un pedido cortés («¿me generás…?»,
 * «¿podés armar…?»); el resto se contesta. El pedido sin ambigüedad es el «+».
 */
const GEN_NOUN =
  /(diagram\w*|document\w*|mermaid|artefact\w*|artifact\w*|roadmap|propuesta|drivers|boceto)|\b(adr|c4|uml|bpmn)\b|mapa de contexto|context map/i;
/** Raíces de crear. Cubren imperativo, voseo e infinitivo (generá, genera, generar). */
// Las raíces son estrechas a propósito: «cre» casaría «creo que…» y «model»,
// «modelo»; ninguna de esas frases pide nada.
const CREAR =
  "gener[aáe]|cr[eé][aáe]|crear|hac[eé]me|hac[eé]|hacer|haz|arm[aáe]|redact|escrib|prepar|elabor|constru|prop[oó]n|dise[ñn][aáe]";
/** Raíces que ya son un artefacto por sí solas («dibujá el flujo»). */
const DIBUJAR = "dibuj|grafic|esquematiz|export|model[aá]";
/** Muletillas que pueden ir antes del verbo: «por favor generá…», «dale, armá…». */
const ANTES = "^\\s*(?:(?:por favor|porfa|ahora|ok|dale|bueno|listo|y|tambi[eé]n|luego)[,\\s]+)*";
const VERBO_CREAR = new RegExp(`${ANTES}(?:${CREAR})\\w*`, "i");
const VERBO_DIBUJAR = new RegExp(`${ANTES}(?:${DIBUJAR})\\w*`, "i");
/** «necesito un documento», «quiero el roadmap»: el deseo apunta al artefacto. */
const QUIERO_ARTEFACTO = new RegExp(
  `\\b(?:quiero|necesito|dame|pasame)\\s+(?:(?:un|una|el|la|los|las|otro|otra|nuevo|nueva)\\s+)*(?:${GEN_NOUN.source})`,
  "i"
);
/** Pedido cortés dentro de una pregunta: «¿me generás…?», «¿podés dibujar…?». */
const PEDIDO_CORTES = new RegExp(
  `\\b(?:me|pod[eé]s|puedes|podr[ií]as|pod[eé]is)\\s+(?:${CREAR}|${DIBUJAR})\\w*`,
  "i"
);
const PREGUNTA = /[¿?]|^\s*(?:qu[eé]|c[oó]mo|cu[aá]l\w*|qui[eé]n\w*|d[oó]nde|cu[aá]nt\w*|por qu[eé]|para qu[eé]|de qu[eé])\b/i;

export function hasGenerationIntent(message: string): boolean {
  const m = (message || "").trim();
  const nombraArtefacto = GEN_NOUN.test(m);
  if (PREGUNTA.test(m)) return PEDIDO_CORTES.test(m);
  if (VERBO_DIBUJAR.test(m)) return true;
  if (VERBO_CREAR.test(m)) return nombraArtefacto;
  return QUIERO_ARTEFACTO.test(m);
}

/**
 * Sanea Mermaid generado por la IA. El modelo pequeño escribe títulos de
 * `subgraph` con espacios/paréntesis (`subgraph Canal Web (Supporting)`) que el
 * parser rechaza. Reescribe cada `subgraph <título>` a la forma válida
 * `subgraph <id>["<título>"]`, salvo que ya venga con id+corchetes. Puro.
 */
export function sanitizeMermaid(code: string): string {
  return code
    .split("\n")
    .map((line) => {
      const m = line.match(/^(\s*)subgraph\s+(.+?)\s*$/);
      if (!m) return line;
      const [, indent, rest] = m;
      // Ya está en forma válida: `id["..."]` o `id[...]` (sin espacios antes del corchete).
      if (/^[A-Za-z0-9_]+\s*\[.*\]$/.test(rest)) return line;
      // Título "limpio" (un solo token válido de id) → dejar tal cual.
      if (/^[A-Za-z0-9_]+$/.test(rest)) return line;
      const title = rest.replace(/^["']|["']$/g, "").trim();
      const id = sanitizeId(title) || "sg";
      return `${indent}subgraph ${id}["${title}"]`;
    })
    .join("\n");
}

/**
 * Notaciones relevantes al turno, en orden de prioridad. La notación NO es una
 * propiedad del chat sino del modelo que se está mirando: si solo se mira (sin
 * pinear vistas) hay que tomar la de la vista activa / del documento, o el
 * agente razona siempre en la notación por defecto (sesgo DDD).
 */
export function resolveNotations(opts: {
  injected?: string[];
  activeNotation?: string;
  /** Notaciones sumadas de la vista activa (vista multinotación). */
  activeExtras?: string[];
  graphNotation?: string;
}): string[] {
  const injected = Array.from(new Set((opts.injected ?? []).filter(Boolean)));
  if (injected.length) return injected;
  const fallback = opts.activeNotation || opts.graphNotation;
  if (!fallback) return [];
  // La vista activa mixta aporta su guía completa: si sólo llegara la
  // principal, el agente trataría como ajenos los elementos que el humano mezcló.
  return Array.from(new Set([fallback, ...(opts.activeExtras ?? [])].filter(Boolean)));
}

/** Notación dominante del turno (la primera de `resolveNotations`). */
const primaryNotation = (input: LitertAgentInput) =>
  getNotation(input.notations?.[0] ?? input.graphData?.notation ?? DEFAULT_NOTATION_ID);

export function buildContext(input: LitertAgentInput): string {
  let ctx = "";
  const n = primaryNotation(input);
  if (input.graphData) {
    // TOON en vez de JSON: poda geometría/colores del lienzo y tabula los nodos
    // y aristas para gastar menos tokens de contexto (ver graph-toon.ts). La
    // leyenda va una sola vez para que el modelo sepa leer el formato tabular.
    // El encabezado y los ejemplos de contenedor salen del REGISTRO de notaciones:
    // hablar de "modelo de dominio"/"Agregado" ante un C4 o un BPMN es lo que
    // arrastraba al modelo a reetiquetar todo en DDD.
    const contenedores = n.elements
      .filter((e) => e.container)
      .map((e) => e.type)
      .slice(0, 3)
      .join(", ");
    ctx += `\n\n### ${n.modelLabel} actual (notación ${n.label} · SOLO LECTURA · formato TOON)\n${TOON_LEGEND}\nUsa el vocabulario EXACTO del modelo: refiérete a cada contenedor por su \`tipo_contenedor\`${
      contenedores ? ` (p.ej. ${contenedores})` : ""
    } sin reetiquetarlo, y a cada nodo por su \`tipo_elemento\`.\n${clamp(
      safeGraphToToon(input.graphData),
      8000
    )}`;
    ctx += conocimientoDelFoco(input.graphData, input.message);
  }
  if (input.views?.length) {
    ctx +=
      `\n\n### Vistas del diseñador\n` +
      input.views
        .map((v) => `- ${v.name} (${v.kind}, ${v.notation ?? DEFAULT_NOTATION_ID})`)
        .join("\n");
  }
  if (input.contextArtifacts?.length) {
    ctx +=
      `\n\n### Artefactos en contexto\n` +
      input.contextArtifacts.map((a) => `#### ${a.title} (${a.kind})\n${clamp(a.content, 3000)}`).join("\n\n");
  }
  const docs = (input.documents ?? []).filter((d) => d.text.trim());
  if (docs.length) {
    ctx +=
      `\n\n### Documentos adjuntos (fuente principal — léelos y básate en su contenido)\n` +
      docs.map((d) => `#### ${d.name}\n${clamp(d.text, 12000)}`).join("\n\n");
  }
  // Adelante: el bucle explorador recorta el contexto por el final, y unos
  // documentos largos se comerían la conversación entera.
  return historyBlock(input.history) + ctx;
}

/**
 * GraphRAG local (spec 027 · FR-033): lo que el grafo sabe —dibujado y
 * deducido— alrededor de los elementos que nombra la pregunta, recortado al
 * presupuesto. Sin foco no se agrega nada: el grafo entero ya va arriba. Nunca
 * rompe el turno: un grafo raro deja el contexto como estaba.
 */
export function conocimientoDelFoco(graph: GraphData | undefined, mensaje: string): string {
  if (!graph) return "";
  try {
    const k = construirConocimiento(graph, { tipo: "proyecto" });
    const foco = focoDeTexto(k, mensaje);
    if (!foco.length) return "";
    const sub = contextoParaIA(k, foco);
    return sub ? `\n\n### Conocimiento alrededor de lo que se pregunta (grafo · TOON)\n${LEYENDA_CONOCIMIENTO}\n${sub}` : "";
  } catch {
    return "";
  }
}

/** Turnos previos que entran al prompt: los últimos, que son los que se retoman. */
const MAX_TURNOS_HISTORIA = 6;
const MAX_CHARS_POR_TURNO = 500;

/**
 * La conversación previa, para que una repregunta («¿y eso qué implica?») no
 * llegue huérfana. El llamador mandaba `history` y nadie lo leía: cada mensaje
 * se respondía como si fuera el primero. Va recortado porque compite por la
 * ventana del modelo local con el inventario y los documentos.
 */
export function historyBlock(history: LitertAgentInput["history"]): string {
  const turnos = (history ?? [])
    .filter((h) => h.content?.trim())
    .slice(-MAX_TURNOS_HISTORIA)
    .map((h) => `- ${h.role === "user" ? "Humano" : "Asistente"}: ${clamp(h.content.trim().replace(/\s+/g, " "), MAX_CHARS_POR_TURNO)}`);
  if (!turnos.length) return "";
  return `\n\n### Conversación previa (contexto: el mensaje nuevo puede retomarla)\n${turnos.join("\n")}`;
}

/**
 * Genera un DOCUMENTO markdown. Usa la guía (`promptHint`) del registro de
 * artefactos para el `kind` dado → la salida sigue el formato esperado por preset.
 */
async function genDocument(
  motor: AgentMotor,
  kind: string,
  title: string,
  instructions: string,
  ctx: string,
  notation?: string
): Promise<string> {
  const def = getDefinition(kind, "document");
  const n = getNotation(notation);
  const sys =
    // El rol sale del registro de notaciones: un documento sobre un C4 no lo
    // escribe un modelador DDD (eso metía Bounded Contexts donde no hay).
    `Eres ${n.analystRole}. Generas documentos claros, en español, en Markdown. Usa el vocabulario y los nombres REALES del modelo (${n.modelLabel}, notación ${n.label}). Responde SÓLO con el Markdown del documento, sin preámbulos.` +
    (def.promptHint ? `\nGuía de formato (${def.label}): ${def.promptHint}` : "");
  return motor.generate([
    { role: "system", content: sys },
    { role: "user", content: `Documento: "${title}" (tipo: ${kind}).\nInstrucciones: ${instructions}${ctx}` },
  ]);
}

/** Genera un DIAGRAMA mermaid usando el tipo y la guía del registro para el `kind`. */
async function genDiagram(
  motor: AgentMotor,
  kind: string,
  title: string,
  instructions: string,
  ctx: string,
  notation?: string
): Promise<string> {
  const def = getDefinition(kind, "diagram");
  const n = getNotation(notation);
  const sys =
    `Notación activa: ${n.label}. ${n.aiGuidance}\n` +
    "Eres experto en Mermaid. Generas diagramas VÁLIDOS en sintaxis Mermaid. Responde SÓLO con el código Mermaid, sin explicación ni fences." +
    // Reglas para evitar los errores típicos del modelo pequeño (paréntesis/espacios
    // en títulos rompen el parser). El sanitizer cubre subgraph; esto ayuda al resto.
    "\nREGLAS: (1) Todo `subgraph` DEBE ser `subgraph id[\"Título con espacios\"]` — nunca `subgraph Título con espacios`. (2) Los ids de nodo son alfanuméricos sin espacios ni paréntesis; el texto visible va entre corchetes: `id[\"Texto (con paréntesis) ok\"]`. (3) Etiquetas de arista entre comillas: `A -- \"texto\" --> B`." +
    (def.mermaidKind ? `\nUsa un diagrama de tipo: ${def.mermaidKind}.` : "") +
    (def.promptHint ? `\nGuía (${def.label}): ${def.promptHint}` : "");
  const raw = await motor.generate([
    { role: "system", content: sys },
    { role: "user", content: `Diagrama: "${title}" (tipo: ${kind}).\nInstrucciones: ${instructions}${ctx}` },
  ]);
  return sanitizeMermaid(stripFence(raw));
}

/**
 * Menú de "kinds" disponibles (del registro) para que el agente elija. El
 * catálogo entero ronda los 3 300 caracteres: con una ventana de 4 096 tokens
 * eso es casi un cuarto del aire de la corrida. Cuando el humano YA eligió el
 * artefacto en el menú «+», el resto del catálogo es peso muerto y se omite
 * (#358).
 */
function toolMenu(requestedKind?: string): string {
  const pedido = resolveArtifactRequest(requestedKind);
  if (pedido) {
    return (
      `\n\nKind del artefacto pedido (es el único que corresponde): ` +
      `${pedido.kind} — ${pedido.label}, con "${pedido.tool}".`
    );
  }
  const docs = documentDefinitions()
    .map((d) => `  • ${d.kind} — ${d.description}`)
    .join("\n");
  const diags = diagramDefinitions()
    .map((d) => `  • ${d.kind} — ${d.description}`)
    .join("\n");
  return (
    `\n\nKinds para generate_document (Markdown):\n${docs}` +
    `\n\nKinds para generate_diagram (Mermaid):\n${diags}` +
    `\n(Puedes inventar un kind kebab-case nuevo si ninguno encaja.)`
  );
}

const MAX_TURNS = 5;

/**
 * Marco de razonamiento del agente según la(s) notación(es) activas. Puro y
 * testeable: mapea las notaciones inyectadas a la `aiGuidance` correspondiente
 * (DDD/BPMN/C4/UML) e indica si DDD está activo (para el addendum de vocabulario).
 * Sin notaciones → DDD por defecto.
 */
export function buildReasoningFrame(opts: {
  notations?: string[];
  hasGraph: boolean;
  systemPrompt?: string;
}): { persona: string; vocabRule: string; dddActive: boolean } {
  const notationIds = Array.from(new Set((opts.notations ?? []).filter(Boolean)));
  // Sin notaciones a la vista se asume la por defecto del registro; dar por
  // sentado DDD dejaba el addendum de dominio activo en modelos que no lo son.
  const activas = notationIds.length ? notationIds : [DEFAULT_NOTATION_ID];
  const dddActive = activas.includes("ddd");
  const guidance = activas
    .map((id) => {
      const n = getNotation(id);
      return `Notación ${n.label}: ${n.aiGuidance}`;
    })
    .join("\n\n");

  const personaBase = opts.systemPrompt?.trim()
    ? opts.systemPrompt.trim()
    : "Eres un Arquitecto de Software Principal que asiste por chat.";
  const persona = `${personaBase}\n${guidance}`;

  // Genérico (nombra por `tipo_contenedor`/`tipo_elemento`, no inventes) para
  // cualquier notación; addendum DDD (Agregado ≠ Bounded Context) solo con DDD
  // activo, para no desinformar en BPMN/C4/UML.
  const vocabRule = opts.hasGraph
    ? `\n\nREGLA de vocabulario (prioritaria): nombra cada contenedor por su \`tipo_contenedor\` literal y cada nodo por su \`tipo_elemento\`; no inventes elementos que no estén en los datos.` +
      (dddActive
        ? ` En DDD un "Agregado" NO es un "Bounded Context": no reetiquetes contenedores ni inventes un "Mapa de Contexto" que no exista en los datos.`
        : "")
    : "";

  return { persona, vocabRule, dddActive };
}

export async function runLitertAgent(entrada: LitertAgentInput): Promise<LitertAgentResult> {
  // Pedido explícito del menú «+»: la orden (con kind y herramienta exactos) va
  // al frente del mensaje, así el resto del bucle no necesita saber de esto.
  const pedido = resolveArtifactRequest(entrada.requestedKind);
  const input: LitertAgentInput = pedido
    ? { ...entrada, message: artifactRequestDirective(pedido, entrada.message) }
    : entrada;
  const ctx = buildContext(input);
  // Notación dominante: rige la persona de los artefactos que se generen.
  const notationId = primaryNotation(input).id;
  const artifacts: AgentArtifactOut[] = [];
  const steps: AgentStepOut[] = [];

  // Marco de razonamiento según las notaciones de las vistas inyectadas: sin ellas
  // se asume DDD; con ellas se inyecta la guía de cada notación para que el modelo
  // NO razone siempre en DDD (ver buildReasoningFrame).
  const { persona, vocabRule } = buildReasoningFrame({
    // Sin vistas pineadas se cae a la notación del documento (no a DDD).
    notations: resolveNotations({
      injected: input.notations,
      graphNotation: input.graphData?.notation,
    }),
    hasGraph: !!input.graphData,
    systemPrompt: input.systemPrompt,
  });

  // Gate de intención: si el usuario NO pide generar un artefacto, se conversa en
  // prosa directa (sin exponer herramientas ni protocolo ReAct). Esto evita que el
  // modelo produzca artefactos por su cuenta, reduce el prefill (más rápido) y hace
  // el streaming limpio (no hay que desenvolver `{"final":...}`, es texto crudo).
  if (!pedido && !hasGenerationIntent(input.message)) {
    // Con catálogo la pregunta puede necesitar una vista que no está abierta: se
    // contesta leyendo, sin plan ni herramientas de generación (consultaLoop).
    if (input.catalog) {
      return consultaLoop(input, input.catalog, {
        ctx: buildContext({ ...input, graphData: undefined }),
        persona,
        vocabRule,
        steps,
      });
    }
    const chatSystem = `${persona}${vocabRule}\n\nResponde de forma directa, clara y en español. NO generes documentos ni diagramas ni ningún artefacto; solo conversa, responde y explica.${ctx}`;
    const convo = await motorDe(input).conversation(chatSystem);
    let reply: string;
    try {
      reply = (await convo.send(input.message, input.onReplyToken)).trim();
    } finally {
      // Liberar el slot de contexto del engine: si queda tomado, la próxima
      // tarea suelta (generar un artefacto) tiene que reabrir y re-prefillar.
      await convo.close();
    }
    return { reply: reply || "Listo.", artifacts, steps };
  }

  // Con catálogo de vistas, el agente RECUPERA el contexto por partes (explorar →
  // plan → consolidar) en vez de recibir un paquete armado antes de saber qué
  // necesita (spec 005). Sin catálogo se sigue el bucle clásico: es lo que usan
  // los llamadores viejos.
  if (input.catalog) {
    return exploreLoop(input, input.catalog, {
      // Sin el grafo entero: en exploración, «Modelo» es una vista más del
      // inventario y el agente la lee si la necesita. Inyectarlo de entrada
      // gastaba media ventana del modelo local antes del primer turno.
      ctx: buildContext({ ...input, graphData: undefined }),
      notationId,
      persona,
      vocabRule,
      state:
        input.run ??
        startRun(
          { uid: newRunId },
          input.message,
          input.budget ?? budgetFromWindow(input.maxTokens)
        ),
      
      steps,
      artifacts,
    });
  }

  const system = `${persona}${vocabRule}

Trabajas en un bucle Razonamiento→Acción. En CADA turno respondes con UN ÚNICO objeto JSON, sin texto fuera de él y sin fences:
- Para usar una herramienta: {"thought":"por qué","action":"<nombre>","args":{...}}
- Para terminar o si solo conversas: {"thought":"...","final":"<respuesta en lenguaje natural>"}

Herramientas (action / args):
- "generate_document" {"kind":"<kind>","title":"...","instructions":"qué contener"} — documento Markdown.
- "generate_diagram" {"kind":"<kind>","title":"...","instructions":"qué representar"} — diagrama Mermaid.
Elige el "kind" del menú según lo que pida el usuario (drivers, propuesta, roadmap, ADR, mapa de contexto, C4, etc.).
${toolMenu(input.requestedKind)}

Dentro de los textos del JSON NO uses comillas dobles (usá 'simples'): una comilla sin escapar rompe el turno.
Si el usuario solo pregunta o conversa, responde directamente con {"final":"..."} SIN herramientas. Tras cada acción recibirás una "Observación"; encadena lo necesario y cierra con {"final":"..."}.${ctx}`;

  // Una sola conversación para todo el bucle: el system+contexto se prefilla UNA
  // vez (queda en el KV-cache) y cada turno sólo agrega la observación nueva. Antes
  // se recreaba la conversación y se reenviaba el transcript entero por turno, lo
  // que re-procesaba el grafo/contexto en cada iteración (el mayor costo local).
  const convo = await motorDe(input).conversation(system);
  const NEXT = `\n\nResponde con el JSON de la próxima acción, o {"final":"..."} si ya puedes responder.`;
  let nextUser = input.message + NEXT;
  let reply = "";

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    // Streamer por turno: emite el texto de `final` en vivo (si el turno lo trae).
    const onToken = input.onReplyToken ? makeFinalStreamer(input.onReplyToken) : undefined;
    const raw = await convo.send(nextUser, onToken);

    const parsed = parseJson(raw) ?? repairProtocolJson(raw);

    // JSON ilegible: si era un turno de PROTOCOLO no se muestra —el JSON del bucle
    // no es una respuesta— y se le pide repetirlo; si era prosa, se muestra.
    if (!parsed || typeof parsed !== "object") {
      if (looksLikeProtocol(raw)) {
        nextUser = `Observación: tu respuesta no era un JSON válido (escapá las comillas dentro de los textos: \\"). Repetí el paso con UN objeto JSON válido.${NEXT}`;
        continue;
      }
      reply = extractField(raw, "final") ?? raw.trim();
      break;
    }
    if (parsed.thought) steps.push({ type: "thought", content: String(parsed.thought) });
    if (parsed.final != null || !parsed.action) {
      reply =
        String(parsed.final ?? "").trim() ||
        extractField(raw, "final") ||
        salvageReply(raw, parsed);
      break;
    }

    const action = String(parsed.action);
    const a = parsed.args || {};
    // Un pedido = UN artefacto. Sin este freno el modelo encadenaba generate_*
    // y salían cinco documentos donde el humano pidió uno.
    if (artifacts.length && (action === "generate_document" || action === "generate_diagram")) {
      nextUser = `Observación: «${artifacts[artifacts.length - 1].title}» ya está generado y un pedido cubre UN artefacto. Cerrá con {"final":"..."}; si hace falta otro, el humano lo pide.${NEXT}`;
      continue;
    }
    const kind = (a.kind && String(a.kind)) || (action === "generate_diagram" ? "diagram" : "document");
    const title = a.title || getDefinition(kind, action === "generate_diagram" ? "diagram" : "document").label;
    steps.push({ type: "action", tool: action, content: `${title} (${kind})` });
    try {
      if (action === "generate_document") {
        const md = await genDocument(motorDe(input), kind, title, a.instructions || "", ctx, notationId);
        artifacts.push({ kind, render: "markdown", title, payload: { markdown: md } });
        nextUser = `Observación: documento "${title}" (${kind}) generado.${NEXT}`;
        steps.push({ type: "observation", content: `Documento "${title}" generado.` });
      } else if (action === "generate_diagram") {
        const code = await genDiagram(motorDe(input), kind, title, a.instructions || "", ctx, notationId);
        artifacts.push({ kind, render: "mermaid", title, payload: { code } });
        nextUser = `Observación: diagrama "${title}" (${kind}) generado.${NEXT}`;
        steps.push({ type: "observation", content: `Diagrama "${title}" generado.` });
      } else {
        nextUser = `Observación: acción inválida "${action}". Usa generate_document/generate_diagram o {"final":"..."}.${NEXT}`;
      }
    } catch (e: any) {
      nextUser = `Observación: ERROR en ${action}: ${String(e?.message ?? e)}${NEXT}`;
      steps.push({ type: "observation", content: `Error en ${action}: ${String(e?.message ?? e)}` });
    }
  }

  if (!reply) {
    reply = artifacts.length ? `Generé «${artifacts[0].title}».` : "Listo.";
  }
  await convo.close(); // libera el slot de contexto del engine
  return { reply, artifacts, steps };
}

/* -------------------------------------------------------------------------- */
/* Bucle con recuperación por partes y human-in-the-loop (spec 005)            */
/* -------------------------------------------------------------------------- */

/** Turnos de una consulta: leer en uno o dos lotes y contestar. */
const MAX_CONSULTA_TURNS = 5;

/**
 * Responde una PREGUNTA sobre el proyecto leyendo las vistas que hagan falta.
 * Es el bucle explorador sin su mitad de generación: no hay plan, ni pregunta
 * al humano, ni artefacto. Antes una pregunta sin intención de generar iba a un
 * chat que sólo veía el grafo activo y los NOMBRES de las otras vistas, así que
 * contestaba sin leer la vista donde estaba la respuesta; y la que nombraba un
 * artefacto caía al bucle de generación y terminaba proponiendo un plan.
 */
async function consultaLoop(
  input: LitertAgentInput,
  cat: Catalog,
  deps: Pick<LoopDeps, "ctx" | "persona" | "vocabRule" | "steps">
): Promise<LitertAgentResult> {
  const { ctx, persona, vocabRule, steps } = deps;
  const paso = (step: AgentStepOut) => {
    steps.push(step);
    input.onStep?.(step);
  };
  const techo = systemBudget(input.maxTokens);
  let state = startRun({ uid: newRunId }, input.message, input.budget ?? budgetFromWindow(input.maxTokens));

  const system = `${persona}${vocabRule}

El humano te hace una PREGUNTA sobre un proyecto cuyo contenido NO conocés todavía: lo LEÉS con herramientas y contestás.
En CADA turno respondés con UN ÚNICO objeto JSON, sin texto fuera de él y sin fences:
- Leer: {"thought":"por qué","action":"<nombre>","args":{...}}
- Contestar: {"thought":"...","final":"<respuesta en español, directa, citando de qué vista sale>"}

Reglas: esto es una consulta, NO un pedido de artefacto: no propongas planes ni generes documentos o diagramas. Si con lo que ya tenés alcanza (o es un saludo), contestá en el primer turno. Si no, leé en lote las vistas del inventario que contengan la respuesta y contestá; no leas más de lo necesario. Si el humano quiere un documento o un diagrama, decile que lo pida con el botón «+» o con «generá…». El campo thought va en UNA frase corta. No inventes nombres de vistas.
IMPORTANTE sobre el JSON: dentro de los textos NO uses comillas dobles (usá 'simples').

${exploreToolMenu(cat, Math.round(techo * 0.4), undefined, false)}${clamp(ctx, Math.round(techo * 0.6))}`;

  const convo = await motorDe(input).conversation(system);
  const NEXT = `\n\nResponde con el JSON del próximo paso.`;
  let nextUser = `${input.message}${NEXT}`;
  let reply = "";
  let hint: AgentHint | undefined;
  let malformados = 0;
  try {
    for (let turn = 0; turn < MAX_CONSULTA_TURNS && !reply; turn++) {
      state = { ...state, turn: state.turn + 1 };
      const onToken = input.onReplyToken ? makeFinalStreamer(input.onReplyToken) : undefined;
      let raw: string;
      try {
        raw = await convo.send(nextUser, onToken);
      } catch (e) {
        if (!esDesbordeDeVentana(e)) throw e;
        hint = "ventana-corta";
        break;
      }
      const parsed = parseJson(raw) ?? repairProtocolJson(raw);
      if (!parsed || typeof parsed !== "object") {
        // Prosa: el modelo contestó sin protocolo, y en una consulta eso ES la respuesta.
        if (!looksLikeProtocol(raw)) {
          reply = raw.trim();
          break;
        }
        if (++malformados > 2) break;
        nextUser = `Observación: tu respuesta no era un JSON válido. Repetí el paso con UN objeto JSON válido, sin comillas dobles dentro de los textos.${NEXT}`;
        continue;
      }
      if (parsed.thought) paso({ type: "thought", content: String(parsed.thought) });
      const action = parsed.action ? String(parsed.action) : "";
      if (action && esLectura(action)) {
        const call = readCallFrom(action, parsed.args || {});
        const r = applyToolCall(state, call, cat);
        state = r.state;
        paso(readStep(action, call, r));
        nextUser = mustConsolidate(state, { maxToolTurns: MAX_CONSULTA_TURNS - 1 })
          ? `Observación: ${r.observation}\n\nYa no hay margen para leer más: contestá ahora con {"final":"..."} usando lo leído.${NEXT}`
          : `Observación: ${r.observation}${NEXT}`;
        continue;
      }
      // Un plan, una pregunta o una herramienta de generación no son respuesta: el
      // modelo chico tira al protocolo que mejor conoce. Se lo encauza una vez.
      if (parsed.plan || parsed.question || action) {
        nextUser = `Observación: esto es una consulta: no hay planes ni artefactos. Contestá la pregunta del humano con {"final":"..."} usando lo leído.${NEXT}`;
        continue;
      }
      reply = String(parsed.final ?? "").trim() || extractField(raw, "final") || salvageReply(raw, parsed);
    }
  } finally {
    await convo.close();
  }

  if (!reply || looksDegenerate(reply)) {
    const leido = state.read.length ? ` Alcancé a leer ${state.read.join(", ")}.` : "";
    reply =
      hint === "ventana-corta"
        ? `Se llenó la ventana del modelo antes de contestar.${leido} Ampliá «Máx. tokens» en Ajustes → Modelo de IA o preguntá sobre una vista concreta (con @).`
        : `No llegué a una respuesta clara.${leido} Probá preguntando sobre una vista concreta (con @).`;
  }
  return { reply, artifacts: [], steps, ...(hint ? { hint } : {}) };
}

/** Turnos del bucle explorador: alcanza para explorar, planificar y consolidar. */
const MAX_EXPLORE_TURNS = 12;
/** Turnos que puede gastar LEYENDO antes de que se le exija consolidar. */
const MAX_TOOL_TURNS = 8;

/**
 * ¿El motor cortó por ventana llena? LiteRT lo dice de dos formas y ninguna es
 * una excepción tipada: «Too many tokens requested» y «Cannot rewind to time_step
 * 0 from 4376. Ringbuffer size is 4096 with sliding window of 512».
 */
export function esDesbordeDeVentana(e: unknown): boolean {
  const msg = String((e as { message?: string })?.message ?? e ?? "");
  return /too many tokens|max.*tokens|context (window|length)|rewind to time_step|ringbuffer/i.test(msg);
}

/**
 * Techo de caracteres del system del bucle explorador, derivado de la ventana del
 * modelo. El system lleva persona + protocolo + menú + inventario + contexto; con
 * 4 096 tokens de ring buffer, pasarse ahí rompe el PRIMER turno (fue el caso:
 * «Cannot rewind to time_step 0 from 4376»).
 */
export function systemBudget(maxTokens: number | undefined): number {
  const ventana = Math.max(512, maxTokens || 4096);
  return Math.max(1200, Math.round(ventana * 3.5 * 0.45));
}

const newRunId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `run-${Math.random().toString(36).slice(2)}`;

interface LoopDeps {
  ctx: string;
  notationId: string;
  persona: string;
  vocabRule: string;
  state: AgentRunState;
  steps: AgentStepOut[];
  artifacts: AgentArtifactOut[];
  /** Observación con la que arranca el turno (reanudación tras decidir el humano). */
  seed?: string;
}

/** Decisión del humano que reanuda una corrida detenida. */
export type ResumeDecision =
  | { kind: "approve" }
  | { kind: "adjust"; feedback: string }
  | { kind: "answer"; answer: string }
  | { kind: "cancel"; reason?: string };

/**
 * Reanuda una corrida que estaba esperando al humano. La conversación con el
 * modelo NO se conserva (no es serializable y el usuario pudo recargar): se abre
 * una nueva y la memoria son las NOTAS de la corrida, que es exactamente para lo
 * que existen.
 */
export async function resumeLitertAgent(
  input: LitertAgentInput & { run: AgentRunState; resume: ResumeDecision }
): Promise<LitertAgentResult> {
  const cat = input.catalog ?? { views: [] };
  const artifacts: AgentArtifactOut[] = [];
  const steps: AgentStepOut[] = [];
  const notationId = primaryNotation(input).id;
  const { persona, vocabRule } = buildReasoningFrame({
    notations: resolveNotations({
      injected: input.notations,
      graphNotation: input.graphData?.notation,
    }),
    hasGraph: !!input.graphData,
    systemPrompt: input.systemPrompt,
  });

  let state = input.run;
  let seed: string;
  switch (input.resume.kind) {
    case "approve": {
      state = approvePlan(state);
      steps.push({ type: "decision", content: "El humano aprobó el plan." });
      input.onStep?.(steps[steps.length - 1]);
      seed = "Observación: el humano APROBÓ el plan. Generá el artefacto con la herramienta correspondiente.";
      break;
    }
    case "adjust": {
      const r = adjustPlan(state, input.resume.feedback);
      state = r.state;
      steps.push({ type: "decision", content: `Ajuste del plan: ${input.resume.feedback}` });
      input.onStep?.(steps[steps.length - 1]);
      seed = `Observación: ${r.observation}`;
      break;
    }
    case "answer": {
      state = answerQuestion(state, input.resume.answer);
      const d = state.decisions[state.decisions.length - 1];
      steps.push({
        type: "decision",
        content: d ? `${d.question} → ${d.answer}${d.assumed ? " (supuesto)" : ""}` : "Respuesta registrada.",
      });
      input.onStep?.(steps[steps.length - 1]);
      seed = `Observación: el humano respondió "${d?.answer ?? ""}"${
        d?.assumed ? " (era un supuesto por defecto, declaralo en el artefacto)" : ""
      }. Seguí.`;
      break;
    }
    case "cancel": {
      state = cancelRun(state, input.resume.reason ?? "cancelado por el humano");
      return {
        reply: `Cancelado: ${state.cancelledReason}. No generé ningún artefacto.`,
        artifacts,
        steps: [...steps, { type: "decision", content: "El humano canceló la corrida." }],
        run: state,
      };
    }
  }

  return exploreLoop(input, cat, {
    ctx: buildContext(input),
    notationId,
    persona,
    vocabRule,
    state,
    steps,
    artifacts,
    seed,
  });
}

const esLectura = (action: string): boolean => (READ_TOOLS as readonly string[]).includes(action);

/** Traduce la acción del modelo a la llamada tipada, tolerando sinónimos en los args. */
function readCallFrom(action: string, a: any): ToolCall {
  const rango = {
    from: Number.isFinite(Number(a.from)) ? Number(a.from) : undefined,
    to: Number.isFinite(Number(a.to)) ? Number(a.to) : undefined,
  };
  switch (action) {
    case "read_views":
      return {
        tool: "read_views",
        names: (Array.isArray(a.names) ? a.names : String(a.names ?? a.name ?? "").split(","))
          .map((x: unknown) => String(x).trim())
          .filter(Boolean),
      };
    case "read_view":
      return { tool: "read_view", name: String(a.name ?? a.view ?? "") };
    case "search_model":
      return { tool: "search_model", term: String(a.term ?? a.query ?? "") };
    case "read_element":
      return { tool: "read_element", name: String(a.name ?? a.element ?? a.id ?? "") };
    case "read_element_doc":
      return {
        tool: "read_element_doc",
        element: String(a.element ?? a.node ?? a.id ?? ""),
        name: String(a.name ?? a.doc ?? a.document ?? ""),
        ...rango,
      };
    case "read_source":
      return { tool: "read_source", name: String(a.name ?? a.doc ?? a.document ?? ""), ...rango };
    case "consultar_grafo":
      return { tool: "consultar_grafo", patron: String(a.patron ?? a.pattern ?? a.query ?? "") };
    case "camino": {
      const opc = (v: unknown) => (v === undefined || v === null || String(v).trim() === "" ? undefined : String(v));
      return {
        tool: "camino",
        desde: String(a.desde ?? a.from ?? ""),
        hasta: opc(a.hasta ?? a.to),
        predicado: opc(a.predicado ?? a.predicate),
      };
    }
    case "por_que":
      return { tool: "por_que", hecho: String(a.hecho ?? a.fact ?? a.patron ?? "") };
    default:
      return { tool: "list_views" };
  }
}

/** Paso de la traza para una lectura: qué herramienta, sobre qué y qué se anotó. */
function readStep(
  action: string,
  call: ToolCall,
  r: { observation: string; note?: { facts: string[] } }
): AgentStepOut {
  return {
    type: action === "search_model" || action === "consultar_grafo" || action === "camino" ? "search" : "read",
    tool: action,
    source:
      call.tool === "read_view" ||
      call.tool === "read_element" ||
      call.tool === "read_source" ||
      call.tool === "read_element_doc"
        ? call.name
        : call.tool === "read_views"
          ? call.names.join(", ")
          : call.tool === "search_model"
            ? call.term
            : call.tool === "consultar_grafo"
              ? call.patron
              : call.tool === "camino"
                ? [call.desde, call.hasta].filter(Boolean).join(" → ")
                : call.tool === "por_que"
                  ? call.hecho
                  : undefined,
    content: r.note ? r.note.facts.join(" ") : clamp(r.observation, 200),
  };
}

/** Menú de herramientas del bucle explorador (lectura + generación). */
function exploreToolMenu(cat: Catalog, invMax = 1200, requestedKind?: string, generar = true): string {
  return `Herramientas de LECTURA (${generar ? "usalas antes de generar; " : ""}el contexto NO viene dado):
- "read_views" {"names":["<vista>","<vista>","<vista>"]} — lee HASTA 3 VISTAS DE UNA VEZ. Es la que conviene: cada turno tuyo tarda, leer de a una cuesta minutos.
- "read_view" {"name":"<nombre exacto>"} — una sola vista.
- "search_model" {"term":"<palabra>"} — dónde aparece un concepto (dice en qué vista vive).
- "read_source" {"name":"<documento>","from":<línea>,"to":<línea>} — un trozo del DOCUMENTO del que salió el modelo (los de abajo). Es lo que sostiene una caja: pedilo cuando te pregunten POR QUÉ el modelo dice lo que dice.
- "read_element" {"name":"<nombre de la caja>"} — la FICHA de una caja: descripción entera, propiedades y ESPECIFICACIÓN (historias, requisitos, criterios). Pedila siempre que una caja venga marcada con {spec}, {props} o {desc+} en una lectura: ahí está el contrato, no en el resumen de 90 caracteres.${
    cat.docs === false
      ? ""
      : `
- "read_element_doc" {"element":"<caja>","name":"<adjunto>","from":<línea>,"to":<línea>} — un trozo del MATERIAL adjunto a una caja (contrato, ejemplo, decisión). Pedilo cuando la caja venga marcada con {docs:N}: el adjunto NO entra solo en el contexto porque no cabe.`
  }
- "consultar_grafo" {"patron":"<Sujeto> <predicado> ?x"} — consulta el GRAFO DE CONOCIMIENTO (lo dibujado y lo deducido). Ej.: "Pagar provoca ?x", "?c dispara ?e; ?e activa ?p" (varios con «;»).
- "camino" {"desde":"<caja>","hasta":"<caja>","predicado":"<opcional>"} — la cadena de flechas de una caja a otra, paso a paso.
- "por_que" {"hecho":"<Sujeto> <predicado> <Objeto>"} — por qué el modelo afirma algo: de qué flechas dibujadas sale.
- "list_views" {} — refrescar el inventario (ya lo tenés abajo: normalmente NO hace falta).

Regla del grafo: ante una pregunta de RELACIONES o de VARIOS SALTOS (qué provoca, de qué depende, qué afecta, quién usa, cómo se llega de A a B), usá consultar_grafo o camino ANTES de contestar, y citá el camino que devuelven. Si devuelven «Desconocido en el modelo», contestá que el modelo no lo sabe: no lo completes con lo que suele pasar.
${
    generar
      ? `
Herramientas de GENERACIÓN (sólo con el plan aprobado):
- "generate_document" {"kind":"<kind>","title":"...","instructions":"qué contener"}
- "generate_diagram" {"kind":"<kind>","title":"...","instructions":"qué representar"}
${toolMenu(requestedKind)}
`
      : ""
  }
Inventario inicial:
${clamp(formatInventory(listViews(cat)), invMax)}${
    sourceInventory(cat) ? `\n\nDocumentos fuente del proyecto (leelos con read_source):\n${clamp(sourceInventory(cat), 600)}` : ""
  }`;
}

function planFromJson(raw: any): Extract<AgentPause, { kind: "plan" }> | null {
  const p = raw?.plan ?? raw;
  if (!p || typeof p !== "object") return null;
  const secciones = Array.isArray(p.sections) ? p.sections : [];
  return {
    kind: "plan",
    title: String(p.title ?? "Artefacto"),
    artifactKind: String(p.artifactKind ?? p.kind ?? "markdown"),
    sections: secciones.map((s: any) => ({
      title: String(s?.title ?? ""),
      sources: (Array.isArray(s?.sources) ? s.sources : [s?.sources])
        .filter(Boolean)
        .map((x: any) => String(x)),
    })),
    // El qué y el porqué, para que el humano sepa lo que aprueba (#613). Si no
    // viene, la tarjeta arma uno determinista (`pause-summary.ts`).
    ...(textoDelModelo(p.summary) ? { summary: textoDelModelo(p.summary) } : {}),
  };
}

function questionFromJson(raw: any): Extract<AgentPause, { kind: "question" }> | null {
  const q = raw?.question ?? raw;
  if (!q || typeof q !== "object" || !q.text) return null;
  return {
    kind: "question",
    id: String(q.id ?? slugishId(String(q.text))),
    text: String(q.text),
    options: (Array.isArray(q.options) ? q.options : []).map((o: any) => String(o)),
    ...(textoDelModelo(q.why) ? { why: textoDelModelo(q.why) } : {}),
  };
}

const slugishId = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40);

/** Pie de cobertura: el artefacto DECLARA qué se leyó y qué no (FR-011). */
function withCoverageFooter(markdown: string, state: AgentRunState): string {
  if (/##\s*Cobertura/i.test(markdown)) return markdown;
  const cob = state.coverage;
  if (!cob) return markdown;
  const lineas = [
    "",
    "## Cobertura",
    `- Revisado: ${cob.readViews.length ? cob.readViews.join(", ") : "sólo el modelo principal"}.`,
    cob.skippedViews.length
      ? `- Sin revisar: ${cob.skippedViews.join(", ")}${cob.reason ? ` (${cob.reason})` : ""}.`
      : "- Sin vistas pendientes.",
  ];
  // Sin citas el documento no es auditable. Se dice acá: inventarlas desde el
  // código sería peor —parecerían verificadas sin serlo—.
  if (!hasCitations(markdown)) {
    lineas.push(
      "- ⚠ El modelo no citó el origen de cada punto: contrastá el contenido contra las vistas revisadas antes de usarlo."
    );
  }
  if (looksLikeNodeDump(markdown, state)) {
    lineas.push(
      "- ⚠ El documento repite elementos del modelo en vez de analizarlos: pedí regenerarlo, o usá un modelo más grande."
    );
  }
  const supuestos = state.decisions.filter((d) => d.assumed);
  if (supuestos.length) {
    lineas.push(
      ...supuestos.map((d) => `- Supuesto: ${d.question} → ${d.answer} (el humano no decidió).`)
    );
  }
  return `${markdown.trimEnd()}\n${lineas.join("\n")}\n`;
}

/**
 * El bucle: explora con las herramientas de lectura, se detiene para que el
 * humano apruebe el plan o responda una duda, y consolida citando lo leído.
 */
async function exploreLoop(
  input: LitertAgentInput,
  cat: Catalog,
  deps: LoopDeps
): Promise<LitertAgentResult> {
  const { ctx, notationId, persona, vocabRule, steps, artifacts } = deps;
  let state = deps.state;
  /** Empuja el paso a la traza y lo anuncia en vivo (mismo dato, dos usos). */
  const paso = (step: AgentStepOut) => {
    steps.push(step);
    input.onStep?.(step);
  };
  // El system tiene que caber en la ventana: se reparte entre el inventario de
  // vistas (que crece con el proyecto) y el contexto adjunto.
  const techo = systemBudget(input.maxTokens);
  const invMax = Math.round(techo * 0.4);
  const ctxMax = Math.round(techo * 0.6);

  const system = `${persona}${vocabRule}

Trabajas en un bucle Razonamiento→Acción sobre un proyecto cuyo contenido NO conocés todavía: lo LEÉS con herramientas.
En CADA turno respondés con UN ÚNICO objeto JSON, sin texto fuera de él y sin fences:
- Leer o generar: {"thought":"por qué","action":"<nombre>","args":{...}}
- Proponer el plan (obligatorio antes de generar): {"thought":"...","plan":{"title":"...","artifactKind":"<kind>","summary":"qué vas a generar, para qué sirve y por qué ese enfoque, en 1-2 frases para el humano","sections":[{"title":"...","sources":["<vista o documento>"]}]}}
- Preguntar al humano SÓLO si la respuesta cambia el resultado: {"thought":"...","question":{"id":"<corto>","text":"...","why":"qué cambia según la opción, en una frase","options":["opción por defecto","alternativa"]}}
- Cerrar conversando: {"thought":"...","final":"<respuesta>"}

Reglas: el campo thought va en UNA frase corta (máximo 15 palabras): lo que escribís de más son segundos de espera para el humano. Ya tenés el inventario abajo, así que empezá leyendo en lote lo que te sirva. Un proyecto suele tener vistas de VARIAS notaciones (DDD, BPMN, C4, UML) y cada una aporta algo distinto: mirá el inventario completo y no planifiques con la primera vista que abriste. Si descartás vistas, decí en el plan por qué. No inventes nombres de vistas (usá los del inventario); no repitas una pregunta ya respondida; cuando te digan que no hay presupuesto, consolidá con lo anotado.
IMPORTANTE sobre el JSON: dentro de los textos NO uses comillas dobles (usá 'simples' si necesitás citar). Una comilla sin escapar rompe el turno.

${exploreToolMenu(cat, invMax, input.requestedKind)}${clamp(ctx, ctxMax)}${memoryBlock(state, Math.round(techo * 0.5))}`;

  const convo = await motorDe(input).conversation(system);
  const NEXT = `\n\nResponde con el JSON del próximo paso.`;
  let nextUser = deps.seed ? `${deps.seed}${NEXT}` : `${input.message}${NEXT}`;
  let reply = "";
  /** Turnos con JSON inválido: a la tercera se corta con un mensaje humano. */
  let malformados = 0;
  /** La ventana del motor se llenó: no es culpa del pedido y tiene arreglo. */
  let desborde = false;

  const generar = async (action: string, a: any): Promise<void> => {
    const tipo = action === "generate_diagram" ? "diagram" : "document";
    const kind = (a?.kind && String(a.kind)) || state.plan?.artifactKind || tipo;
    const title = a?.title || state.plan?.title || getDefinition(kind, tipo).label;
    const instrucciones = String(a?.instructions ?? "");
    state = { ...state, coverage: coverageOf(state, cat) };
    paso({ type: "consolidate", content: `Consolidando "${title}" con ${state.notes.length} nota(s).` });
    // También se acota: el turno de consolidación abre su propia conversación y
    // tiene que caber en la misma ventana que todo lo demás.
    const consolidado = `\n\n${clamp(consolidationPrompt(state), techo)}`;

    if (action === "generate_diagram") {
      const code = await genDiagram(motorDe(input), kind, title, instrucciones, consolidado, notationId);
      artifacts.push({ kind, render: "mermaid", title, payload: { code } });
      return;
    }
    let md = await genDocument(motorDe(input), kind, title, instrucciones, consolidado, notationId);

    // Un documento que sólo repite los nodos del lienzo no sirve para nada: se
    // pide UNA reescritura con la regla al frente. Si insiste, se avisa abajo.
    if (looksLikeNodeDump(md, state)) {
      steps.push({ type: "observation", content: "El borrador repetía los elementos del modelo: pido reescritura." });
      md = await genDocument(motorDe(input),
        kind,
        title,
        `${instrucciones}\n\nEl borrador anterior era un VOLCADO: listaba los nombres de los elementos del diagrama como si fueran hallazgos. Reescribilo: cada punto es una afirmación sobre el sistema con su consecuencia, y los elementos van SÓLO en la cita.`,
        consolidado,
        notationId
      );
    }

    let v = validateCitations(md, state);
    if (!v.ok) {
      // Un intento de corrección: citar una fuente que no se leyó hace que la
      // trazabilidad MIENTA, y eso es peor que no tenerla.
      const aviso = `${instrucciones}\n\nCORREGÍ: estas citas no corresponden a nada leído: ${v.invalid.join(
        ", "
      )}. Usá sólo las fuentes y elementos listados.`;
      md = await genDocument(motorDe(input), kind, title, aviso, consolidado, notationId);
      v = validateCitations(md, state);
      if (!v.ok) md = stripInvalidCitations(md, v.invalid);
    }
    artifacts.push({ kind, render: "markdown", title, payload: { markdown: withCoverageFooter(md, state) } });
  };

  for (let turn = 0; turn < MAX_EXPLORE_TURNS; turn++) {
    state = { ...state, turn: state.turn + 1 };
    const onToken = input.onReplyToken ? makeFinalStreamer(input.onReplyToken) : undefined;
    let raw: string;
    try {
      raw = await convo.send(nextUser, onToken);
    } catch (e: any) {
      // La ventana del modelo local se llenó (LiteRT: «Too many tokens
      // requested»). No es un error del usuario ni algo que reintentar igual:
      // se cierra la exploración y se consolida con lo anotado.
      if (!esDesbordeDeVentana(e)) throw e;
      paso({ type: "observation", content: "Se llenó la ventana del modelo: consolido con lo leído." });
      state = { ...state, budgetLeft: 0 };
      desborde = true;
      break;
    }
    const parsed = parseJson(raw) ?? repairProtocolJson(raw);

    if (!parsed || typeof parsed !== "object") {
      // Turno de protocolo irrecuperable: se le pide de nuevo en vez de mostrarle
      // al usuario el JSON del bucle (que no es una respuesta).
      if (looksLikeProtocol(raw)) {
        malformados++;
        // Turno cortado por la ventana (#601): el próximo intento muere igual,
        // así que si ya hay material leído se salta directo al plan de rescate.
        const cortado = esObjetoSinCerrar(raw) && state.read.length > 0;
        if (malformados <= 2 && !cortado) {
          // El segundo aviso trae el molde exacto: repetir el mismo reproche no
          // corrige a un modelo chico, mostrarle la forma sí.
          nextUser =
            malformados === 1
              ? `Observación: tu respuesta no era un JSON válido (revisá las comillas dentro de los textos: se escriben \\"). Repetí el paso con UN objeto JSON válido.${NEXT}`
              : `Observación: seguís devolviendo JSON inválido. Copiá EXACTAMENTE esta forma, sin comillas dobles dentro de los textos y sin nada antes ni después: {"thought":"una frase corta","action":"read_views","args":{"names":["<vista del inventario>"]}}${NEXT}`;
          continue;
        }
        // Calle sin salida antes: se cortaba sin ofrecer nada. Si ya se leyó algo,
        // se propone un plan armado con eso y decide el humano; el modelo sólo
        // tenía que redactarlo, y eso es lo que falló.
        const rescate = needsPlan(state)
          ? fallbackPlan(state, { artifactKind: state.plan?.artifactKind ?? input.requestedKind })
          : null;
        if (rescate) {
          const r = registerPlan(state, rescate, cat);
          if (!r.observation) {
            state = r.state;
            paso({
              type: "plan",
              content: state.plan!.sections.map((sec) => `${sec.title} ← ${sec.sources.join(", ")}`).join(" · "),
            });
            await convo.close();
            const motivo = cortado
              ? "Se llenó la ventana del modelo a mitad de un paso."
              : "El modelo no logró escribir un paso válido tres veces.";
            return {
              reply: `${motivo} Armé el plan con lo que ya leí (${state.read.join(
                ", "
              )}): revisalo y aprobalo para que genere el artefacto.`,
              artifacts,
              steps,
              run: state,
            };
          }
        }
        if (cortado) {
          // Sin plan rescatable (ya había uno aprobado, p.ej.): es la ventana, y
          // el cierre de abajo lo nombra y ofrece ampliarla.
          paso({ type: "observation", content: "Se llenó la ventana del modelo: consolido con lo leído." });
          state = { ...state, budgetLeft: 0 };
          desborde = true;
          break;
        }
        reply =
          "No pude seguir: el modelo devolvió un formato inválido tres veces y todavía no había leído nada. Probá de nuevo, con menos vistas en el pedido, o con un modelo más grande.";
        break;
      }
      reply = extractField(raw, "final") ?? raw.trim();
      break;
    }
    if (parsed.thought) paso({ type: "thought", content: String(parsed.thought) });

    // --- Plan: el primer punto donde decide el humano ---
    if (parsed.plan) {
      const plan = planFromJson(parsed);
      const r = plan ? registerPlan(state, plan, cat) : { state, observation: "Plan ilegible." };
      state = r.state;
      if (r.observation) {
        nextUser = `Observación: ${r.observation}${NEXT}`;
        continue;
      }
      paso({
        type: "plan",
        content: state.plan!.sections.map((sec) => `${sec.title} ← ${sec.sources.join(", ")}`).join(" · "),
      });
      return {
        reply: `Antes de generar «${state.plan!.title}», revisá el plan.`,
        artifacts,
        steps,
        run: state,
      };
    }

    // --- Pregunta al humano ---
    if (parsed.question) {
      const q = questionFromJson(parsed);
      const r = q ? registerQuestion(state, q) : { state, observation: "Pregunta ilegible." };
      state = r.state;
      if (r.observation) {
        nextUser = `Observación: ${r.observation}${NEXT}`;
        continue;
      }
      paso({ type: "question", content: q!.text });
      // La pausa puede durar minutos: no tiene sentido retener el contexto del
      // engine mientras se espera al humano (el resume abre conversación nueva).
      await convo.close();
      return { reply: q!.text, artifacts, steps, run: state };
    }

    if (parsed.final != null || !parsed.action) {
      reply = String(parsed.final ?? "").trim() || extractField(raw, "final") || salvageReply(raw, parsed);
      break;
    }

    const action = String(parsed.action);
    const a = parsed.args || {};

    // --- Lecturas ---
    if (esLectura(action)) {
      const call = readCallFrom(action, a);
      const r = applyToolCall(state, call, cat);
      state = r.state;
      paso(readStep(action, call, r));
      nextUser = mustConsolidate(state, { maxToolTurns: MAX_TOOL_TURNS })
        ? `Observación: ${r.observation}\n\nYa no hay margen para leer más: proponé el plan (o generá si ya está aprobado) con lo anotado.${NEXT}`
        : `Observación: ${r.observation}${NEXT}`;
      continue;
    }

    // --- Generación: exige plan aprobado ---
    if (action === "generate_document" || action === "generate_diagram") {
      if (needsPlan(state)) {
        nextUser = `Observación: antes de generar tenés que proponer el plan (secciones y de qué vista sale cada una) y esperar la aprobación del humano.${NEXT}`;
        continue;
      }
      // Un plan aprobado autoriza UN artefacto (título + kind + secciones). Sin este
      // freno el modelo seguía llamando a generate_* y salían cinco artefactos que el
      // humano nunca aprobó, narrándose a sí mismo que "fueron aprobados".
      if (artifacts.length) {
        nextUser = `Observación: el plan aprobado cubre UN artefacto y «${
          artifacts[artifacts.length - 1].title
        }» ya está en el lienzo. Cerrá con {"final":"..."}; si hace falta otro artefacto, el humano lo pide y se aprueba un plan nuevo.${NEXT}`;
        continue;
      }
      const title = a?.title || state.plan?.title || "artefacto";
      paso({ type: "action", tool: action, content: String(title) });
      try {
        await generar(action, a);
        nextUser = `Observación: "${title}" generado y puesto en el lienzo. Cerrá con {"final":"..."} resumiendo qué hiciste.${NEXT}`;
        paso({ type: "observation", content: `"${title}" generado.` });
      } catch (e: any) {
        nextUser = `Observación: ERROR generando: ${String(e?.message ?? e)}${NEXT}`;
        paso({ type: "observation", content: `Error generando: ${String(e?.message ?? e)}` });
      }
      continue;
    }

    nextUser = `Observación: acción inválida "${action}". Disponibles: ${READ_TOOLS.join(
      ", "
    )}, generate_document, generate_diagram.${NEXT}`;
  }

  // Red de seguridad: se agotaron los turnos con el plan aprobado y sin artefacto
  // ⇒ se consolida con lo leído en vez de cerrar con las manos vacías (FR-013).
  if (!artifacts.length && !needsPlan(state) && !isCancelled(state)) {
    try {
      await generar("generate_document", { kind: state.plan?.artifactKind, title: state.plan?.title });
    } catch {
      /* si tampoco se puede generar, el reply de abajo lo dice */
    }
  }

  // El turno de cierre es lo primero que degenera en un modelo chico. Si salió
  // basura, se descarta y se cuenta lo que realmente pasó: el artefacto ya está
  // en el lienzo y el humano necesita saber de dónde salió, no ver el descarte.
  let hint: AgentHint | undefined;
  if (!reply || looksDegenerate(reply)) {
    const vistas = state.read.length ? ` leyendo ${state.read.join(", ")}` : "";
    if (artifacts.length) {
      reply = `Listo: «${artifacts[artifacts.length - 1].title}» está en el lienzo${vistas}.`;
    } else if (desborde || (state.budgetLeft <= 0 && !state.read.length)) {
      // Problema de VENTANA, no del pedido: se nombra lo que se alcanzó a leer y
      // se dice qué mover. La UI convierte esto en un botón (#358). El
      // presupuesto de lectura agotado NO entra acá: `budgetLeft` es `RUN_BUDGET`
      // (agent-run.ts), no la ventana del motor, y ampliar «Máx. tokens» no lo
      // mueve — ofrecer ese botón manda al humano a repetir una corrida que va a
      // morir igual.
      hint = "ventana-corta";
      const leido = state.read.length
        ? ` Alcancé a leer ${state.read.join(", ")}.`
        : " No alcancé a leer ninguna vista.";
      reply = `Se llenó la ventana del modelo antes de terminar.${leido} Ampliá «Máx. tokens» en Ajustes → Modelo de IA (o pedí el artefacto sobre menos vistas) y volvé a pedirlo.`;
    } else if (!isCancelled(state) && needsPlan(state)) {
      // Se acabaron los turnos sin que el modelo escribiera un plan válido. Tirar
      // lo leído es lo peor que se puede hacer: se arma el plan con eso y decide
      // el humano, igual que en la rama de JSON roto.
      const rescate = fallbackPlan(state, {
        artifactKind: state.plan?.artifactKind ?? input.requestedKind,
      });
      // El rescate no vuelve a discutirse por cobertura: no quedan turnos para leer.
      const r = rescate
        ? registerPlan({ ...state, planRejections: MAX_RECHAZOS_POR_COBERTURA }, rescate, cat)
        : null;
      if (r && !r.observation) {
        state = r.state;
        paso({
          type: "plan",
          content: state.plan!.sections.map((sec) => `${sec.title} ← ${sec.sources.join(", ")}`).join(" · "),
        });
        await convo.close();
        return {
          reply: `Me quedé sin turnos antes de que el modelo escribiera un plan. Armé uno con lo que leí (${state.read.join(
            ", "
          )}): revisalo y aprobalo para que genere el artefacto.`,
          artifacts,
          steps,
          run: state,
        };
      }
      // Sin plan rescatable: si además no se leyó nada, el modelo no llegó a
      // ninguna parte y la ventana es lo único que el humano puede mover.
      hint = "ventana-corta";
      reply = state.read.length
        ? `Me quedé sin turnos sin un plan utilizable, aunque leí ${state.read.join(
            ", "
          )}. Ampliá «Máx. tokens» en Ajustes → Modelo de IA y volvé a pedirlo, o pedilo sobre menos vistas.`
        : "Me quedé sin turnos y el modelo no llegó a leer nada del proyecto. Ampliá «Máx. tokens» en Ajustes → Modelo de IA y volvé a pedirlo, o pedilo con más detalle.";
    } else if (state.budgetLeft <= 0) {
      // Presupuesto de LECTURA agotado con material leído y plan aprobado: la
      // red de seguridad de arriba ya intentó generar con eso y no salió. Lo que
      // el humano puede mover acá es el ALCANCE, no la ventana: por eso no hay
      // `hint` y no se ofrece el botón de ampliar.
      reply = `Gasté todo el presupuesto de lectura en ${state.read.join(
        ", "
      )} y no llegué a armar el artefacto. Pedilo sobre menos vistas —una sola alcanza para empezar— y va a rendir más.`;
    } else {
      reply = "No llegué a generar nada: probá pidiéndolo de nuevo con más detalle.";
    }
  }
  await convo.close(); // libera el slot de contexto del engine
  return { reply, artifacts, steps, run: { ...state, pause: undefined }, hint };
}
