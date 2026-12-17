// =============================================================================
// Catálogo declarativo de tareas de IA.
//
// Cada entrada describe UNA capacidad de IA y su tier. El router elige el motor.
// Para añadir una función de IA nueva: agrega aquí una entrada — nada más.
//
//   light  → IA local (Qwen): sugerencias cortas y frecuentes en el diseñador.
//   heavy  → IA remota (Gemini): análisis estructurado del panel de agentes.
// =============================================================================

import type { AiTask } from "./router";
import { seccionDeDocumentos, type DocumentoDeContexto } from "./builder-documentos";
import { parseIntencion, type ModoConstructor } from "./builder-intent";
import {
  promptDescribeNode,
  promptLinkLabel,
  promptBigPictureDescription,
  promptClassifyType,
  promptSuggestName,
  promptSuggestTags,
  promptSuggestNext,
  promptSuggestSpec,
  promptOrdenarBandas,
  promptRevisarDisposicion,
  withReference,
  SYSTEM_PROMPT_DESIGNER,
} from "@/lib/template-prompt";
import { rotuloDeterminista, rotulosAdmitidos, siguientesPosibles } from "@/lib/ontology/next-step";
import { getNotation, notationTypes } from "@/lib/notations";
import { tboxDe } from "@/lib/ontology/tbox";
import { specFromLines, type ElementSpec } from "@/lib/element-spec";
import { BUILDER_LOCAL_MAX_CHARS } from "./agent-engine";
import { citaConRutaBase, lineaRutaBase } from "@/lib/source-base";
import { leerPropuestas, type Propuesta } from "@/lib/layout/agente/revision";

/**
 * Tipos que puede devolver la IA para una vista: los de SU notación. Sin
 * notación (llamadas legadas) se cae a la notación por defecto, pero la UI la
 * pasa siempre: así una vista BPMN nunca recibe tipos DDD.
 */
const typesFor = (notation?: string) => notationTypes(notation);

// Recorta espacios ANTES de quitar comillas: la IA local suele devolver la
// respuesta con espacios alrededor (p. ej. `  "texto"  `). Trim → quita comillas
// de los bordes → trim final por si quedaban espacios internos al borde.
const stripQuotes = (s: string) => s.trim().replace(/^["'`]+|["'`]+$/g, "").trim();

// --- Tareas LIGERAS (IA local) ---

export const describeNodeTask: AiTask<
  { tipo: string; nombre: string; descripcion?: string; referencia?: string; notation?: string },
  string
> = {
  id: "describe-node",
  tier: "light",
  maxLocalChars: 600,
  buildPrompt: (i) => ({
    prompt: withReference(promptDescribeNode(i.tipo, i.nombre, i.descripcion, i.notation), i.referencia),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw) => stripQuotes(raw),
};

/** Clasifica el tipo del nodo; la salida se valida contra los tipos de su notación. */
export const classifyTypeTask: AiTask<
  { nombre: string; descripcion?: string; referencia?: string; notation?: string },
  string
> = {
  id: "classify-type",
  tier: "light",
  maxLocalChars: 800,
  buildPrompt: (i) => ({
    prompt: withReference(
      promptClassifyType(i.nombre, i.descripcion || "", typesFor(i.notation), i.notation),
      i.referencia
    ),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw, i) => {
    const clean = stripQuotes(raw).toLowerCase();
    const tipos = typesFor(i?.notation);
    return (
      tipos.find((t) => clean === t.toLowerCase()) ||
      tipos.find((t) => clean.includes(t.toLowerCase())) ||
      ""
    );
  },
};

/** Sugiere un nombre según el tipo y la convención de nombres de la notación. */
export const suggestNameTask: AiTask<
  { tipo: string; descripcion?: string; referencia?: string; notation?: string },
  string
> = {
  id: "suggest-name",
  tier: "light",
  maxLocalChars: 800,
  buildPrompt: (i) => ({
    prompt: withReference(promptSuggestName(i.tipo, i.descripcion || "", i.notation), i.referencia),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw) => stripQuotes(raw).replace(/\.$/, "").trim(),
};

/** Sugiere tecnologías/etiquetas (devuelve un array). */
export const suggestTagsTask: AiTask<{ tipo: string; nombre: string; descripcion?: string; referencia?: string }, string[]> = {
  id: "suggest-tags",
  tier: "light",
  maxLocalChars: 800,
  buildPrompt: (i) => ({
    prompt: withReference(promptSuggestTags(i.tipo, i.nombre, i.descripcion || ""), i.referencia),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw) =>
    stripQuotes(raw)
      .split(/[,\n;]+/)
      .map((t) => t.trim())
      .filter((t) => t && t.length < 30)
      .slice(0, 6),
};

/** Sugiere el siguiente elemento del flujo de la notación {tipo, nombre, relacion}. */
export const suggestNextTask: AiTask<
  { tipo: string; nombre: string; descripcion?: string; referencia?: string; notation?: string },
  { tipo: string; nombre: string; relacion: string }
> = {
  id: "suggest-next",
  tier: "light",
  maxLocalChars: 900,
  buildPrompt: (i) => {
    // #766: si el reglamento acota qué puede seguir, el modelo sólo elige entre eso.
    const posibles = siguientesPosibles(i.tipo, i.notation);
    const tipos = posibles.length ? posibles.map((p) => p.tipo) : typesFor(i.notation);
    const regla = posibles.length
      ? `\n\nSegún el reglamento de la notación, después de un «${i.tipo}» sólo puede venir: ${posibles.map((p) => `${p.tipo} (${p.etiqueta})`).join(", ")}. Elegí uno de esos tipos.`
      : "";
    return {
      prompt: withReference(promptSuggestNext(i.tipo, i.nombre, i.descripcion || "", tipos, i.notation) + regla, i.referencia),
      system: SYSTEM_PROMPT_DESIGNER,
    };
  },
  parse: (raw, i) => {
    const parts = stripQuotes(raw).split("|").map((s) => s.trim());
    const t = (parts[0] || "").toLowerCase();
    const posibles = i ? siguientesPosibles(i.tipo, i.notation) : [];
    const tipos = posibles.length ? posibles.map((p) => p.tipo) : typesFor(i?.notation);
    // Fallback = el tipo por defecto de LA notación (antes siempre "Evento", que
    // en BPMN/C4/UML metía un elemento ajeno al diagrama) si el reglamento lo
    // admite; si no, el primero admitido. El orden de los predicados no sirve
    // de preferencia: en BPMN, después de una Tarea, el primero es el Almacén.
    const porDefecto = getNotation(i?.notation).defaultType;
    const tipo =
      tipos.find((x) => x.toLowerCase() === t) ||
      tipos.find((x) => t.includes(x.toLowerCase())) ||
      (!posibles.length || tipos.includes(porDefecto) ? porDefecto : posibles[0].tipo);
    // La relación la fija el predicado que une los tipos; el modelo sólo la da sin reglamento.
    const relacion = posibles.find((p) => p.tipo === tipo)?.etiqueta ?? (parts[2] || "produce").toLowerCase();
    return { tipo, nombre: parts[1] || "", relacion };
  },
};

export const linkLabelTask: AiTask<
  {
    sourceName: string;
    sourceType: string;
    targetName: string;
    targetType: string;
    referencia?: string;
    notation?: string;
  },
  string
> = {
  id: "link-label",
  tier: "light",
  maxLocalChars: 600,
  // #766: si el par de tipos admite un solo significado, el rótulo es ése, sin modelo.
  resolver: (i) => rotuloDeterminista(i.sourceType, i.targetType, i.notation),
  buildPrompt: (i) => {
    const admitidos = rotulosAdmitidos(i.sourceType, i.targetType, i.notation);
    const regla = admitidos.length ? `\n\nRótulos que el reglamento admite entre estos tipos: ${admitidos.join(", ")}. Preferí uno de ellos.` : "";
    return {
      prompt: withReference(promptLinkLabel(i.sourceName, i.sourceType, i.targetName, i.targetType, i.notation) + regla, i.referencia),
      system: SYSTEM_PROMPT_DESIGNER,
    };
  },
  parse: (raw) => stripQuotes(raw).replace(/\.$/, "").toLowerCase(),
};

/** Un predicado que la IA puede elegir: los compatibles con los tipos de los extremos. */
export interface PredicadoOpcion {
  id: string;
  etiqueta: string;
  descripcion?: string;
}

/**
 * Elige el SIGNIFICADO de una flecha ambigua (spec 027 · FR-034, R-07). Sólo a
 * demanda —botón «Sugerir con IA» del selector—: la propuesta determinista
 * (`sugerirPredicado`) ya resuelve las etiquetas claras. La IA elige DE LA
 * LISTA; lo que no esté en ella se descarta (`null`), nunca se inventa un
 * predicado. `structured` porque la respuesta es un objeto con una forma fija.
 */
export const suggestPredicateTask: AiTask<
  {
    etiqueta?: string;
    origen: { nombre: string; tipo: string };
    destino: { nombre: string; tipo: string };
    compatibles: PredicadoOpcion[];
    notation?: string;
  },
  { predicado: string; razon: string } | null
> = {
  id: "suggest-predicate",
  tier: "light",
  structured: true,
  maxLocalChars: 1500,
  buildPrompt: (i) => ({
    prompt: [
      `Relación del diagrama (notación ${getNotation(i.notation).label}):`,
      `«${i.origen.nombre}» (${i.origen.tipo}) → «${i.destino.nombre}» (${i.destino.tipo})${i.etiqueta?.trim() ? `, rotulada «${i.etiqueta.trim()}»` : ", sin rótulo"}.`,
      "¿Qué SIGNIFICA esta flecha? Elegí UNO de estos predicados (id: lectura — para qué sirve):",
      ...i.compatibles.map((p) => `- ${p.id}: ${p.etiqueta}${p.descripcion ? ` — ${p.descripcion}` : ""}`),
      'Respondé SÓLO con JSON: {"predicado":"<id de la lista>","razon":"<una frase>"}. Si ninguno encaja, usá "relacionado_con" si está en la lista.',
    ].join("\n"),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw, i) => parseSugerenciaPredicado(raw, i?.compatibles ?? []),
};

/** El predicado elegido, sólo si está en la lista; `null` si la IA respondió otra cosa. */
export function parseSugerenciaPredicado(raw: string, compatibles: PredicadoOpcion[]): { predicado: string; razon: string } | null {
  const ids = new Set(compatibles.map((p) => p.id));
  const json = raw.match(/\{[\s\S]*\}/)?.[0];
  if (json) {
    try {
      const o = JSON.parse(json) as { predicado?: unknown; razon?: unknown };
      const predicado = typeof o.predicado === "string" ? o.predicado.trim() : "";
      // Si la IA eligió fuera de la lista, se descarta: rescatar un id de su
      // razón le atribuiría una elección que no hizo.
      return ids.has(predicado) ? { predicado, razon: typeof o.razon === "string" ? o.razon.trim() : "" } : null;
    } catch {
      /* el modelo local a veces rompe el JSON: se intenta con el texto */
    }
  }
  // Sin JSON legible: el primer id de la lista que aparezca como palabra en la respuesta.
  const predicado = [...ids].find((id) => new RegExp(`\\b${id}\\b`).test(raw));
  return predicado ? { predicado, razon: "" } : null;
}

/** Un elemento de otra vista que podría ser el mismo concepto (o realizarlo). */
export interface CandidatoVinculo {
  id: string;
  nombre: string;
  tipo: string;
  vista: string;
}

/** Un par que propone la IA: el elemento de la ficha con uno de los candidatos. */
export interface ParPropuesto {
  candidato: string;
  tipo: "es_mismo_que" | "realiza";
  razon: string;
}

/** Tope de candidatos que viajan al prompt: más no entra en la ventana local. */
export const MAX_CANDIDATOS_VINCULO = 20;

/**
 * Sugiere vínculos entre vistas que el nombre no delata (spec 027 · FR-034,
 * FR-038): «Cobros» en el Event Storming y «Pagos» en el C4. La IA sólo puede
 * elegir candidatos de la lista; cada par vuelve como PROPUESTA y el humano
 * decide (FR-036). Lo que contradiga el reglamento lo rechaza `validarVinculo`
 * antes de guardarse.
 */
export const suggestEquivalencesTask: AiTask<
  { elemento: CandidatoVinculo; candidatos: CandidatoVinculo[]; notation?: string },
  ParPropuesto[]
> = {
  id: "suggest-equivalences",
  tier: "light",
  structured: true,
  maxLocalChars: 2000,
  buildPrompt: (i) => ({
    prompt: [
      `Elemento: «${i.elemento.nombre}» (${i.elemento.tipo}) en la vista «${i.elemento.vista}».`,
      "¿Cuáles de estos elementos de OTRAS vistas representan el mismo concepto, o lo implementan?",
      ...i.candidatos.slice(0, MAX_CANDIDATOS_VINCULO).map((c) => `- ${c.id}: «${c.nombre}» (${c.tipo}) en «${c.vista}»`),
      "Tipos: es_mismo_que (el mismo concepto en otra notación) o realiza (uno implementa al otro, p. ej. un sistema y el contexto de negocio que cubre).",
      'Respondé SÓLO con JSON: {"pares":[{"candidato":"<id de la lista>","tipo":"es_mismo_que|realiza","razon":"<una frase>"}]}. Si ninguno encaja: {"pares":[]}.',
    ].join("\n"),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw, i) => parsePares(raw, i?.candidatos ?? []),
};

/** Los pares válidos: candidato de la lista, tipo conocido, sin repetir. */
export function parsePares(raw: string, candidatos: CandidatoVinculo[]): ParPropuesto[] {
  const ids = new Set(candidatos.map((c) => c.id));
  const json = raw.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return [];
  let pares: unknown;
  try {
    pares = (JSON.parse(json) as { pares?: unknown }).pares;
  } catch {
    return [];
  }
  if (!Array.isArray(pares)) return [];
  const vistos = new Set<string>();
  const out: ParPropuesto[] = [];
  for (const p of pares) {
    if (!p || typeof p !== "object") continue;
    const { candidato, tipo, razon } = p as Record<string, unknown>;
    if (typeof candidato !== "string" || !ids.has(candidato) || vistos.has(candidato)) continue;
    if (tipo !== "es_mismo_que" && tipo !== "realiza") continue;
    vistos.add(candidato);
    out.push({ candidato, tipo, razon: typeof razon === "string" ? razon.trim() : "" });
  }
  return out;
}

/** Tope del fragmento que viaja: la propuesta se pide por trozos del documento. */
export const MAX_FRAGMENTO_PROPUESTA = 6000;

/**
 * La IA lee un fragmento de la fuente y PROPONE hechos (spec 027 · US8, FR-034,
 * FR-036): elementos con su tipo y relaciones con un predicado del reglamento,
 * cada uno con la cita que lo sostiene. `heavy` y `structured`: leer y
 * estructurar un documento es la tarea larga por excelencia, y la respuesta
 * tiene forma fija. Nada de lo que devuelve se aplica: `revisarPropuestas` lo
 * valida contra el reglamento y el humano acepta o descarta.
 */
export const proposeFactsTask: AiTask<
  { fragmento: string; fuente: string; notation?: string; existentes: string[] },
  HechoPropuestoIA[]
> = {
  id: "propose-facts",
  tier: "heavy",
  structured: true,
  buildPrompt: (i) => {
    const t = tboxDe(i.notation);
    const n = getNotation(i.notation);
    return {
      prompt: [
        `Leé el fragmento de «${i.fuente}» y proponé HECHOS para un diagrama ${n.label}.`,
        `Tipos de elemento: ${notationTypes(i.notation).join(", ")}.`,
        "Predicados (id: lectura — origen → destino):",
        ...t.predicados.map((p) => `- ${p.id}: ${p.etiqueta}${p.dominio || p.rango ? ` — ${(p.dominio ?? ["*"]).join("|")} → ${(p.rango ?? ["*"]).join("|")}` : ""}`),
        i.existentes.length ? `Ya existen (reusá estos nombres tal cual): ${i.existentes.slice(0, 60).join(", ")}.` : "El diagrama está vacío.",
        "Cada elemento NUEVO necesita su hecho de tipo: {\"s\":\"<nombre>\",\"p\":\"es\",\"o\":\"<tipo>\"}. Cada relación usa un id de predicado.",
        "Cada hecho lleva `cita`: el pasaje textual del fragmento que lo sostiene. Si el fragmento no lo dice, no lo propongas.",
        'Respondé SÓLO con JSON: {"hechos":[{"s":"...","p":"...","o":"...","cita":"..."}]}.',
        "",
        "Fragmento:",
        i.fragmento.slice(0, MAX_FRAGMENTO_PROPUESTA),
      ].join("\n"),
      system: SYSTEM_PROMPT_DESIGNER,
    };
  },
  parse: (raw) => parseHechosPropuestos(raw),
};

export interface HechoPropuestoIA {
  s: string;
  p: string;
  o: string;
  cita: string;
}

/** Los hechos bien formados de la respuesta (lo demás se descarta, no se adivina). */
export function parseHechosPropuestos(raw: string): HechoPropuestoIA[] {
  const json = raw.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return [];
  let hechos: unknown;
  try {
    hechos = (JSON.parse(json) as { hechos?: unknown }).hechos;
  } catch {
    return [];
  }
  if (!Array.isArray(hechos)) return [];
  const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return hechos
    .filter((h): h is Record<string, unknown> => !!h && typeof h === "object")
    .map((h) => ({ s: texto(h.s), p: texto(h.p), o: texto(h.o), cita: texto(h.cita) }))
    .filter((h) => h.s && h.p && h.o)
    .slice(0, 40);
}

/**
 * Ordena las BANDAS del diagrama (contextos, participantes, límites) para el
 * botón «Organizar → Sugerir con IA».
 *
 * Contrato deliberado: la IA devuelve NOMBRES en orden, nunca coordenadas. La
 * geometría la calcula el layout determinista, así que una respuesta mala
 * produce como mucho un orden discutible — no solapamientos ni elementos fuera
 * de su banda. `parse` descarta lo que no exista en el diagrama y completa lo
 * que falte respetando el orden original.
 */
export const orderLanesTask: AiTask<
  { bandas: string[]; resumen: string; notation?: string },
  string[]
> = {
  id: "order-lanes",
  tier: "light",
  maxLocalChars: 2000,
  buildPrompt: (i) => ({
    prompt: promptOrdenarBandas(i.bandas, i.resumen, i.notation),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw, input) => {
    const conocidas = input?.bandas ?? [];
    const normalizar = (s: string) => stripQuotes(s).toLowerCase();
    const porNombre = new Map(conocidas.map((b) => [normalizar(b), b]));
    const propuestas: string[] = [];
    for (const trozo of stripQuotes(raw).split(/\||\n/)) {
      const banda = porNombre.get(normalizar(trozo));
      // Nombre inventado o repetido → fuera. La IA no puede introducir grupos.
      if (banda && !propuestas.includes(banda)) propuestas.push(banda);
    }
    // Lo que la IA no mencionó conserva su orden original, al final.
    return [...propuestas, ...conocidas.filter((b) => !propuestas.includes(b))];
  },
};

/**
 * Revisión del lienzo por el modelo (#835): recibe lo que se ve (`informeVisual`)
 * y propone «mover X junto a Y». El agente de disposición prueba y mide cada
 * propuesta; el parse descarta nombres inventados, grupos y líneas mal formadas.
 *
 * `heavy`: razonar sobre la geometría de todo el lienzo es trabajo de modelo
 * grande; en modo híbrido va a la nube.
 */
export const reviewLayoutTask: AiTask<{ informe: string; cajas: string[]; notation?: string }, Propuesta[]> = {
  id: "review-layout",
  tier: "heavy",
  maxLocalChars: 8000,
  buildPrompt: (i) => ({
    prompt: promptRevisarDisposicion(i.informe, i.notation),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw, input) => leerPropuestas(raw, input?.cajas ?? []),
};

export const bigPictureDescTask: AiTask<{ resumen: string; notation?: string }, string> = {
  id: "bigpicture-description",
  tier: "light",
  maxLocalChars: 2000,
  buildPrompt: (i) => ({
    prompt: promptBigPictureDescription(i.resumen, i.notation),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw) => stripQuotes(raw),
};

/**
 * Borrador de la ESPECIFICACIÓN de un elemento (tab «Spec» de la ficha).
 *
 * `tier: "heavy"` **con** `buildPrompt` y sin `structured`: es una tarea larga,
 * así que en modo híbrido sube a la nube, pero en el modo por defecto (`local`)
 * la atiende LiteRT-LM y el botón funciona sin llave ni conexión (P4). Marcarla
 * `structured` la habría dejado muerta sin API key, que es justo lo contrario de
 * "la IA es local por defecto".
 *
 * `parse` NUNCA lanza: una respuesta que no dice nada devuelve `undefined` y la
 * ficha conserva intacto lo que el usuario escribió a mano.
 */
export const suggestSpecTask: AiTask<
  { tipo: string; nombre: string; descripcion?: string; referencia?: string; notation?: string },
  ElementSpec | undefined
> = {
  id: "suggest-spec",
  tier: "heavy",
  buildPrompt: (i) => ({
    prompt: withReference(
      promptSuggestSpec(i.tipo, i.nombre, i.descripcion ?? "", i.notation),
      i.referencia
    ),
    system: SYSTEM_PROMPT_DESIGNER,
  }),
  parse: (raw) => specFromLines(raw),
};

// --- Turno del agente CONSTRUCTOR (014, #308) ---

/**
 * Un turno del bucle del agente constructor: el prompt ya viene armado (menú de
 * herramientas + estado de la corrida) y la salida es la acción en texto, que
 * `builder-tools.parseBuilderAction` interpreta.
 *
 * Es `heavy`: el constructor escribe sobre el modelo del humano y lo que publica
 * no se deshace solo, así que en híbrido nunca cae al motor local (#666). Los
 * modos `local`/`cli` no llegan acá con el local: `motorDelConstructor` los pasa
 * al CLI o bloquea la corrida.
 */
export const builderTurnTask: AiTask<{ prompt: string; system?: string }, string> = {
  id: "builder-turn",
  tier: "heavy",
  buildPrompt: (i) => ({ prompt: i.prompt, system: i.system }),
  parse: (raw) => raw.trim(),
};

// --- Intención del pedido al CONSTRUCTOR (#800) ---

/** Turnos previos que se le muestran al modelo: «hacelo» sólo se entiende con lo de antes. */
export const INTENT_MAX_TURNOS = 4;

const turnosRecientes = (historial: { role: string; content: string }[] | undefined, n: number, tope: number) =>
  (historial ?? [])
    .slice(-n)
    .map((h) => `${h.role === "user" ? "HUMANO" : "AGENTE"}: ${h.content.slice(0, tope)}`)
    .join("\n");

/**
 * Desempate de intención: `classifyIntent` resuelve por reglas lo que la FORMA
 * de la frase deja claro; esto corre sólo cuando no alcanza («¿y si agregamos
 * una caché?», «hacelo», «el servicio hace demasiadas cosas»). Una inferencia
 * corta dice si el humano quiere una respuesta, un diagrama entero o un cambio
 * puntual. `heavy` como el resto del constructor: nunca cae al motor local (#666).
 *
 * El prompt define cada intención por lo que HACE el agente después —es eso lo
 * que el modelo tiene que elegir— y fija el desempate del lado seguro: ante la
 * duda, `consulta`, que no escribe.
 */
export const intentTask: AiTask<
  {
    mensaje: string;
    vista?: { nombre?: string; elementos: number; notation?: string };
    historial?: { role: string; content: string }[];
  },
  { modo: ModoConstructor; motivo: string }
> = {
  id: "builder-intent",
  tier: "heavy",
  structured: true,
  buildPrompt: (i) => {
    const previo = turnosRecientes(i.historial, INTENT_MAX_TURNOS, 400);
    return {
      prompt: [
        i.vista
          ? `VISTA ABIERTA: "${i.vista.nombre ?? "sin nombre"}"${i.vista.notation ? ` (${i.vista.notation})` : ""}, ${i.vista.elementos} elemento(s).`
          : "",
        previo ? `CONVERSACIÓN PREVIA:\n${previo}` : "",
        `MENSAJE DEL HUMANO: ${i.mensaje}`,
        'Respondé SÓLO con JSON: {"intencion":"consulta|creativo|editor|refinar|ambiguo","motivo":"<una frase>"}',
      ]
        .filter(Boolean)
        .join("\n\n"),
      system: [
        "Clasificás la INTENCIÓN de un mensaje en el chat de una herramienta de diagramas de arquitectura.",
        "Elegí UNA, por lo que el agente debe hacer después:",
        "- consulta: el humano quiere una RESPUESTA en texto (pregunta, pide explicar, opinar, comparar, evaluar una idea, o conversa). El diagrama NO se modifica.",
        "- creativo: quiere que se dibuje o rehaga un diagrama ENTERO.",
        "- editor: quiere UN cambio concreto sobre el diagrama que ya está (agregar, quitar, renombrar, conectar, mover).",
        "- refinar: da una corrección, una preferencia o una mejora sobre el diagrama que YA está, para que se rehaga con eso («usar Fargate y Postgres», «mejor con Aurora», «no, que sea serverless», «le falta una caché», «me gustaría tener un WAF», «separá lectura y escritura»). Dice cómo tiene que QUEDAR.",
        "- ambiguo: ni con la conversación previa se puede saber.",
        "Una idea planteada como pregunta («¿y si agregamos X?», «¿se puede…?») es consulta: quiere evaluarla antes de hacerla.",
        "Una observación o una opinión sin orden («esto no escala», «el servicio hace demasiado», «la base debería estar replicada») es consulta: dice cómo ve el diagrama, no pide tocarlo.",
        "Si el AGENTE acaba de proponer o dibujar algo y el humano contesta corrigiéndolo («no, con X», «mejor Y», «así no»), es refinar.",
        "Entre editor y refinar: si nombra UNA pieza y UNA operación, editor; si cambia una tecnología, un criterio o varias cosas a la vez, refinar.",
        "Un mensaje corto que confirma o remite a lo anterior («dale», «hacelo», «sí») toma la intención de lo que el AGENTE propuso en el turno previo.",
        "Ante la duda entre consulta y una escritura, elegí consulta: modificar el diagrama sin que lo pidan es el error grave.",
      ].join("\n"),
    };
  },
  parse: (raw) => parseIntencion(raw),
};

/** Turnos previos que entran a la respuesta de una consulta: el hilo, no el archivo. */
export const ANSWER_MAX_TURNOS = 6;

/**
 * La respuesta a una CONSULTA hecha al constructor (#800): «¿para qué dos ALB?».
 * El modelo recibe la vista abierta en Mermaid y contesta sobre ESE diagrama; no
 * tiene herramientas, así que no puede tocar nada. Si de la respuesta se sigue
 * un cambio, lo ofrece y espera: lo hace el próximo pedido del humano.
 */
export const builderAnswerTask: AiTask<
  {
    pregunta: string;
    vista?: { nombre?: string; notation?: string; diagrama?: string };
    historial?: { role: string; content: string }[];
    /** Adjuntos del turno y contexto de referencia (#822). */
    documentos?: DocumentoDeContexto[];
  },
  string
> = {
  id: "builder-answer",
  tier: "heavy",
  buildPrompt: (i) => {
    const previo = turnosRecientes(i.historial, ANSWER_MAX_TURNOS, 800);
    return {
      prompt: [
        i.vista?.diagrama
          ? `DIAGRAMA ABIERTO — vista "${i.vista.nombre ?? "sin nombre"}"${i.vista.notation ? ` (${i.vista.notation})` : ""}, en Mermaid:\n${i.vista.diagrama}`
          : `La vista "${i.vista?.nombre ?? "abierta"}" está vacía: todavía no hay diagrama.`,
        seccionDeDocumentos(i.documentos),
        previo ? `CONVERSACIÓN PREVIA:\n${previo}` : "",
        `PREGUNTA: ${i.pregunta}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      system: [
        "Sos el agente CONSTRUCTOR de Processflow Architect, un arquitecto de software que conversa sobre el diagrama del humano.",
        "El humano hizo una PREGUNTA: respondela. No modificás nada en este turno y no decís que lo hiciste.",
        "Respondé sobre ESTE diagrama: nombrá sus elementos y relaciones tal como aparecen.",
        "Si la pregunta es por qué algo está así, explicá la razón de diseño con tu conocimiento de arquitectura —para qué sirve, qué pasaría sin eso— aunque el diagrama no la escriba: es la razón habitual de ese patrón, y decí si en este caso se justifica o sobra.",
        "Si algo que preguntan no está en el diagrama, decí que no está en vez de suponerlo.",
        "Sé directo: la respuesta primero, en pocas frases; sin repetir la pregunta ni listar todo el diagrama.",
        "Si de tu respuesta se sigue un cambio útil, ofrecelo en UNA frase al final («Si querés, lo agrego») y esperá: no lo hagas.",
        "A un saludo o un agradecimiento, contestá breve y decí qué podés hacer: responder sobre el modelo, proponer un diagrama completo o cambiar algo puntual.",
        "Respondé en español, en texto plano o Markdown simple. Nunca en JSON.",
      ].join("\n"),
    };
  },
  parse: (raw) => raw.trim(),
};

/**
 * Un turno del ANALISTA del chat de la app cuando no razona el motor local
 * (feature 030, #791). El prompt ya viene armado por `runLitertAgent` (system +
 * conversación reenviada, ver `agent-motor.ts`); acá sólo se declara para que
 * pase por el router como cualquier otra función de IA. `heavy`: es un bucle
 * de agente con el modelo entero como contexto.
 */
export const analystTurnTask: AiTask<{ prompt: string; system?: string }, string> = {
  id: "analyst-turn",
  tier: "heavy",
  buildPrompt: (i) => ({ prompt: i.prompt, system: i.system }),
  parse: (raw) => raw.trim(),
};

// --- Chat sobre UNA caja con la IA de la app (#459) ---

/** Turnos previos que entran al prompt: más es ruido y tamaño para el motor local. */
export const ELEMENT_CHAT_MAX_TURNOS = 6;

/**
 * El tab «Agente» de la ficha cuando no hay Claude Code ni Codex (o se elige la
 * IA de la app): conversación sobre la caja abierta con el motor de Ajustes.
 * No tiene tools: la app le pasa la ficha (tipo, descripción, spec, vecinos) y
 * el agente contesta; lo que proponga lo aplica el humano. `light` con techo:
 * en local corre local y en híbrido una conversación larga sale a la nube.
 */
export const elementChatTask: AiTask<
  {
    nombre: string;
    tipo: string;
    vista: string;
    notation?: string;
    descripcion?: string;
    /** La spec actual en markdown (vacío si no tiene). */
    spec?: string;
    entrantes?: string[];
    salientes?: string[];
    /** Campo «Fuente» de la caja (#636). */
    fuente?: string;
    /**
     * Ruta base de las fuentes (#670). El llamador la pasa sólo fuera del modo
     * local: al motor chico no le sirve una ruta que no puede abrir.
     */
    rutaBase?: string;
    /** Lo que el humano llamó del contexto de referencia para este mensaje. */
    documentos?: DocumentoDeContexto[];
    historial?: { role: "user" | "assistant"; text: string }[];
    mensaje: string;
  },
  string
> = {
  id: "element-chat",
  tier: "light",
  maxLocalChars: BUILDER_LOCAL_MAX_CHARS,
  buildPrompt: (i) => {
    const lista = (v?: string[]) => (v?.length ? v.map((x) => `"${x}"`).join(", ") : "ninguno");
    const previos = (i.historial ?? []).slice(-ELEMENT_CHAT_MAX_TURNOS);
    return {
      system: [
        `Sos un arquitecto que ayuda a pulir UNA caja de un diagrama ${i.notation ?? ""} en Processflow Architect.`.replace("  ", " "),
        "Respondé en español, corto y concreto, en Markdown. No inventes lo que la ficha no dice: marcalo como pendiente de aclarar.",
        "No podés modificar el diagrama: si proponés una especificación, escribila para que el humano la aplique desde el tab Spec.",
      ].join("\n"),
      prompt: [
        `CAJA: "${i.nombre}" (${i.tipo}) en la vista "${i.vista}".`,
        `DESCRIPCIÓN: ${i.descripcion?.trim() || "(sin descripción)"}`,
        `LA LLAMAN: ${lista(i.entrantes)}`,
        `LLAMA A: ${lista(i.salientes)}`,
        ...(i.fuente?.trim() ? [`FUENTE: ${citaConRutaBase(i.fuente.trim(), i.rutaBase)}`] : []),
        ...(i.rutaBase ? [lineaRutaBase(i.rutaBase)] : []),
        `SPEC ACTUAL:\n${i.spec?.trim() || "(sin spec)"}`,
        ...(i.documentos?.length ? ["", seccionDeDocumentos(i.documentos)] : []),
        ...(previos.length
          ? ["", "CONVERSACIÓN PREVIA:", ...previos.map((t) => `${t.role === "user" ? "HUMANO" : "VOS"}: ${t.text}`)]
          : []),
        "",
        `HUMANO: ${i.mensaje}`,
      ].join("\n"),
    };
  },
  parse: (raw) => raw.trim(),
};

// --- Diagrama COMPLETO en una inferencia (015, #337) ---

/**
 * El modo CREATIVO del constructor: una sola inferencia devuelve el diagrama
 * entero en Mermaid, y el arnés lo convierte a grafo (`fromMermaid`).
 *
 * Por qué Mermaid y no el grafo: el modelo local conoce Mermaid de su
 * entrenamiento; encadenar quince llamadas MCP no lo conoce —63 pasos y el
 * lienzo vacío, medido (#332)—. Y por qué el tipo va EXPLÍCITO en cada caja: la
 * silueta no identifica el tipo (doce tipos DDD son elipses), así que sin el
 * `<i>Tipo</i>` la vuelta tendría que adivinar, que es justo lo que §P6 prohíbe.
 *
 * `heavy` y `structured`: la propuesta respeta una convención exacta y pisa la
 * vista del humano, así que nunca la resuelve el motor local (#666): en híbrido
 * va a la nube y en `local`/`cli` la corrida usa el CLI o no arranca
 * (`motorDelConstructor`).
 *
 * (La tarea de marca, `brandFromSiteTask`, va al final del archivo.)
 */
export const creativeDiagramTask: AiTask<
  {
    pedido: string;
    /** Lo que ya existe en la vista, en Mermaid (vacío si la vista está vacía). */
    existente?: string;
    notation?: string;
    /** Hallazgos del intento anterior, para el ÚNICO reintento. */
    hallazgos?: string[];
    /** Adjuntos del turno y contexto de referencia (#822). */
    documentos?: DocumentoDeContexto[];
  },
  string
> = {
  id: "creative-diagram",
  tier: "heavy",
  structured: true,
  buildPrompt: (i) => {
    const tipos = notationTypes(i.notation, { includeContainers: true });
    const contenedores = notationTypes(i.notation, { includeContainers: true }).filter(
      (t) => !notationTypes(i.notation).includes(t)
    );
    return {
      prompt: [
        `PEDIDO: ${i.pedido}`,
        seccionDeDocumentos(i.documentos),
        i.existente
          ? `LO QUE YA HAY EN LA VISTA (Mermaid):\n\`\`\`mermaid\n${i.existente}\n\`\`\`\nConservá lo que siga teniendo sentido: lo que repitas con el mismo nombre se reconoce como el mismo elemento.`
          : "La vista está vacía.",
        `TIPOS VÁLIDOS de la notación ${getNotation(i.notation).label}: ${tipos.join(", ")}.`,
        contenedores.length ? `De esos, agrupan a otros (van como subgraph): ${contenedores.join(", ")}.` : "",
        [
          "CONVENCIÓN (obligatoria):",
          "- Respondé UN bloque ```mermaid con un `flowchart LR`, y nada más.",
          '- Cada caja lleva su tipo en la etiqueta: id["Nombre<br><i>Tipo</i>"].',
          '- Un contenedor es un subgraph con la misma etiqueta: subgraph id["Nombre<br><i>Tipo</i>"] … end.',
          "- El tipo tiene que ser UNO de la lista de arriba, escrito igual.",
          "- Las relaciones van con --> y su etiqueta: a -->|\"hace algo\"| b.",
          "- No pongas posiciones, colores ni classDef: la geometría la pone la app.",
        ].join("\n"),
        i.hallazgos?.length
          ? `EL INTENTO ANTERIOR TUVO ESTOS PROBLEMAS (corregilos):\n${i.hallazgos.map((h) => `- ${h}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      system:
        "Sos un arquitecto que dibuja diagramas en Mermaid. Respondés SÓLO con el bloque ```mermaid pedido, sin explicaciones.",
    };
  },
  // El modelo local suele envolver el bloque en prosa; lo que importa es el
  // flowchart. Sin bloque marcado, se busca el `flowchart` a secas antes de
  // darse por vencido: tirar una respuesta útil por la envoltura sería absurdo.
  parse: (raw) => {
    const bloque = /```(?:mermaid)?\s*([\s\S]*?)```/i.exec(raw);
    const texto = (bloque?.[1] ?? raw).trim();
    const inicio = texto.search(/^\s*(flowchart|graph)\b/im);
    return inicio >= 0 ? texto.slice(inicio).trim() : "";
  },
};

/** Turnos previos que acompañan a una corrección: el hilo que explica a qué responde. */
export const REFINE_MAX_TURNOS = 6;

/**
 * REFINAR la vista abierta (#806): el humano corrige o mejora lo que ya está
 * dibujado —«para esa vista usar ECS con Fargate y Postgres», «mejor con
 * Aurora»— y una inferencia devuelve el diagrama COMPLETO ya corregido, en la
 * misma convención Mermaid del modo creativo.
 *
 * Es una tarea aparte de `creative-diagram` porque la consigna es la opuesta:
 * allá se propone; acá se CONSERVA todo lo que la corrección no toca, con su
 * nombre y su tipo, para que cada caja se reconozca como la misma y no pierda su
 * posición. Lleva la conversación: «no, mejor con X» sólo se entiende con lo que
 * se dijo antes. `heavy` y `structured`, como el resto del constructor (#666).
 */
export const refineDiagramTask: AiTask<
  {
    /** La corrección o mejora, como la escribió el humano. */
    correccion: string;
    /** El diagrama actual de la vista, en Mermaid. */
    existente: string;
    notation?: string;
    historial?: { role: string; content: string }[];
    /** Hallazgos del intento anterior, para el ÚNICO reintento. */
    hallazgos?: string[];
    /** Adjuntos del turno y contexto de referencia (#822). */
    documentos?: DocumentoDeContexto[];
  },
  string
> = {
  id: "refine-diagram",
  tier: "heavy",
  structured: true,
  buildPrompt: (i) => {
    const tipos = notationTypes(i.notation, { includeContainers: true });
    const contenedores = tipos.filter((t) => !notationTypes(i.notation).includes(t));
    const previo = turnosRecientes(i.historial, REFINE_MAX_TURNOS, 600);
    return {
      prompt: [
        previo ? `CONVERSACIÓN PREVIA:\n${previo}` : "",
        `CORRECCIÓN DEL HUMANO: ${i.correccion}`,
        seccionDeDocumentos(i.documentos),
        `DIAGRAMA ACTUAL (Mermaid):\n\`\`\`mermaid\n${i.existente}\n\`\`\``,
        [
          "QUÉ HACER:",
          "- Devolvé el diagrama COMPLETO ya corregido, no sólo lo que cambia.",
          "- Aplicá lo que pide la corrección. Lo que la corrección no toca queda IGUAL: mismo nombre, mismo tipo, mismas relaciones.",
          "- Si reemplaza una tecnología o un componente, cambiá las cajas afectadas y reconectá sus relaciones para que nada quede suelto.",
          "- No agregues ni quites nada que la corrección no pida.",
          // Una notación no tiene un tipo por tecnología (en C4 todo servicio es
          // «Contenedor»): sin decir dónde va, el modelo devolvía el diagrama tal
          // cual y la corrección se perdía (#808).
          "- Una tecnología, plataforma o producto que no tiene un tipo propio en la lista se escribe en el NOMBRE de la caja («Servicio de pagos» → «Servicio de pagos (ECS Fargate)»).",
          "- El resultado tiene que ser DISTINTO del actual: si lo devolvés igual, la corrección no se aplicó.",
        ].join("\n"),
        `TIPOS VÁLIDOS de la notación ${getNotation(i.notation).label}: ${tipos.join(", ")}.`,
        contenedores.length ? `De esos, agrupan a otros (van como subgraph): ${contenedores.join(", ")}.` : "",
        [
          "CONVENCIÓN (obligatoria):",
          "- Respondé UN bloque ```mermaid con un `flowchart LR`, y nada más.",
          '- Cada caja lleva su tipo en la etiqueta: id["Nombre<br><i>Tipo</i>"].',
          '- Un contenedor es un subgraph con la misma etiqueta: subgraph id["Nombre<br><i>Tipo</i>"] … end.',
          "- El tipo tiene que ser UNO de la lista de arriba, escrito igual.",
          "- Las relaciones van con --> y su etiqueta: a -->|\"hace algo\"| b.",
          "- No pongas posiciones, colores ni classDef: la geometría la pone la app.",
        ].join("\n"),
        i.hallazgos?.length
          ? `EL INTENTO ANTERIOR TUVO ESTOS PROBLEMAS (corregilos):\n${i.hallazgos.map((h) => `- ${h}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      system:
        "Sos un arquitecto que corrige un diagrama existente en Mermaid según la retroalimentación del humano. " +
        "No tenés herramientas ni hace falta: tu única salida es el bloque ```mermaid con el diagrama corregido, sin explicaciones.",
    };
  },
  // Misma envoltura tolerada que en el modo creativo: lo que importa es el flowchart.
  parse: (raw) => creativeDiagramTask.parse!(raw),
};

/**
 * Mapeo de marca desde un sitio (spec 023). Recibe los COLORES CANDIDATOS que
 * la heurística ya encontró en la página (con su frecuencia y contexto) y las
 * familias tipográficas, y devuelve qué candidato es papel, tinta, atenuado,
 * acento y enlace. `parse` sólo acepta colores que estaban entre los
 * candidatos: la IA mejora el mapeo, nunca inventa un color que la página no
 * tenga. Estructurada: en híbrido va a la nube; en local corre local.
 */
export const brandFromSiteTask: AiTask<
  {
    url: string;
    /** `color · veces · contextos` por línea. */
    candidatos: { color: string; veces: number; contextos: string[] }[];
    familias: string[];
  },
  { paper?: string; ink?: string; muted?: string; accent?: string; link?: string; fuente?: string; razones?: string } | null
> = {
  id: "brand-from-site",
  tier: "heavy",
  structured: true,
  maxLocalChars: 6000,
  buildPrompt: (i) => ({
    prompt: [
      `Sitio: ${i.url}`,
      "COLORES ENCONTRADOS EN SU CSS (color HSL · veces · dónde):",
      ...i.candidatos.slice(0, 24).map((c) => `- "${c.color}" · ${c.veces} · ${c.contextos.slice(0, 2).join("; ")}`),
      i.familias.length ? `FAMILIAS TIPOGRÁFICAS: ${i.familias.join(", ")}` : "",
      [
        "TAREA: elegí, SÓLO entre esos colores (copiá el string HSL tal cual), cuál es:",
        "- paper: el fondo de la página (claro en un sitio claro, oscuro en uno oscuro).",
        "- ink: el color del texto principal.",
        "- muted: el texto secundario (captions, pie, menús).",
        "- accent: el color de marca que usan los botones y llamadas a la acción. UNO solo.",
        "- link: el color de los enlaces (si es el mismo que accent, repetilo).",
        "- fuente: la familia del cuerpo, si está entre las familias.",
        'Respondé SÓLO un JSON: {"paper":"…","ink":"…","muted":"…","accent":"…","link":"…","fuente":"…","razones":"una frase"}. Omití la clave que no puedas decidir.',
      ].join("\n"),
    ]
      .filter(Boolean)
      .join("\n\n"),
    system: "Sos un diseñador que lee el CSS de un sitio y nombra su paleta por rol. Respondés sólo JSON.",
  }),
  parse: (raw, input) => {
    const bloque = /\{[\s\S]*\}/.exec(raw);
    if (!bloque) return null;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(bloque[0]);
    } catch {
      return null;
    }
    const validos = new Set((input?.candidatos ?? []).map((c) => c.color));
    const color = (k: string) => (typeof data[k] === "string" && validos.has(data[k] as string) ? (data[k] as string) : undefined);
    const familias = new Set(input?.familias ?? []);
    const fuente = typeof data.fuente === "string" && familias.has(data.fuente) ? data.fuente : undefined;
    const out = {
      paper: color("paper"),
      ink: color("ink"),
      muted: color("muted"),
      accent: color("accent"),
      link: color("link"),
      fuente,
      razones: typeof data.razones === "string" ? data.razones.slice(0, 200) : undefined,
    };
    return Object.values(out).some((v) => v !== undefined) ? out : null;
  },
};
