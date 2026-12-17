import { describe, it, expect } from "vitest";
import {
  describeNodeTask,
  classifyTypeTask,
  suggestNameTask,
  suggestTagsTask,
  suggestNextTask,
  linkLabelTask,
  bigPictureDescTask,
  orderLanesTask,
  creativeDiagramTask,
  suggestPredicateTask,
  parseSugerenciaPredicado,
  suggestEquivalencesTask,
  parsePares,
  proposeFactsTask,
  parseHechosPropuestos,
} from "@/lib/ai/tasks";
import { DEFAULT_NOTATION_ID, notationTypes } from "@/lib/notations";

describe("LIGHT task metadata", () => {
  const lightTasks = [
    describeNodeTask,
    classifyTypeTask,
    suggestNameTask,
    suggestTagsTask,
    suggestNextTask,
    linkLabelTask,
    bigPictureDescTask,
    orderLanesTask,
  ];

  it("all light tasks have tier 'light', a unique non-empty id, buildPrompt and parse, no structured/remoteFlow", () => {
    const ids = new Set<string>();
    for (const t of lightTasks) {
      expect(t.tier).toBe("light");
      expect(typeof t.id).toBe("string");
      expect(t.id.length).toBeGreaterThan(0);
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
      expect(typeof t.buildPrompt).toBe("function");
      expect(typeof t.parse).toBe("function");
      // Light tasks are local-only: not structured, no remoteFlow.
      expect(t.structured).toBeUndefined();
      expect(t.remoteFlow).toBeUndefined();
    }
  });

  it("all light tasks declare a positive maxLocalChars", () => {
    for (const t of lightTasks) {
      expect(typeof t.maxLocalChars).toBe("number");
      expect(t.maxLocalChars as number).toBeGreaterThan(0);
    }
  });
});

describe("describeNodeTask", () => {
  it("has expected id/tier", () => {
    expect(describeNodeTask.id).toBe("describe-node");
    expect(describeNodeTask.tier).toBe("light");
    expect(describeNodeTask.maxLocalChars).toBe(600);
  });

  it("buildPrompt interpolates tipo, nombre and a system prompt (with descripcion)", () => {
    const { prompt, system } = describeNodeTask.buildPrompt!({
      tipo: "Comando",
      nombre: "Registrar Pago",
      descripcion: "Registra un pago entrante.",
    });
    expect(prompt.length).toBeGreaterThan(0);
    expect(prompt).toContain("Registrar Pago");
    expect(prompt).toContain("Comando");
    expect(prompt).toContain("Registra un pago entrante.");
    expect(typeof system).toBe("string");
    expect((system as string).length).toBeGreaterThan(0);
  });

  it("buildPrompt works without descripcion (new-description branch)", () => {
    const { prompt } = describeNodeTask.buildPrompt!({
      tipo: "Evento",
      nombre: "Pago Registrado",
    });
    expect(prompt).toContain("Pago Registrado");
    expect(prompt).toContain("descripción nueva");
  });

  it("parse strips surrounding quotes (no leading/trailing whitespace)", () => {
    expect(describeNodeTask.parse!('"una frase descriptiva"')).toBe("una frase descriptiva");
    expect(describeNodeTask.parse!("`backtick`")).toBe("backtick");
    expect(describeNodeTask.parse!("sin comillas")).toBe("sin comillas");
  });

  it("strips quotes even when surrounded by whitespace", () => {
    // stripQuotes ahora hace trim ANTES de quitar comillas, así que las respuestas
    // de la IA con espacios alrededor (`  "texto"  `) quedan limpias.
    expect(describeNodeTask.parse!('  "una frase descriptiva"  ')).toBe("una frase descriptiva");
  });
});

describe("classifyTypeTask", () => {
  it("has expected id/tier", () => {
    expect(classifyTypeTask.id).toBe("classify-type");
    expect(classifyTypeTask.tier).toBe("light");
    expect(classifyTypeTask.maxLocalChars).toBe(800);
  });

  it("buildPrompt interpola nombre y lista los tipos de la notación por defecto", () => {
    const { prompt } = classifyTypeTask.buildPrompt!({
      nombre: "Pago Aprobado",
      descripcion: "Un hecho que ya ocurrió.",
    });
    expect(prompt).toContain("Pago Aprobado");
    expect(prompt).toContain("Un hecho que ya ocurrió.");
    for (const t of notationTypes(DEFAULT_NOTATION_ID)) expect(prompt).toContain(t);
  });

  it("con notación BPMN ofrece SUS tipos y ninguno de DDD", () => {
    const { prompt } = classifyTypeTask.buildPrompt!({ nombre: "Validar factura", notation: "bpmn" });
    expect(prompt).toContain("Tarea");
    expect(prompt).toContain("Compuerta Exclusiva");
    expect(prompt).not.toContain("Objeto de Valor");
    expect(prompt).toContain("analista de procesos de negocio (BPMN)");
  });

  it("parse casa contra los tipos de la notación de la entrada", () => {
    expect(classifyTypeTask.parse!("tarea", { nombre: "x", notation: "bpmn" })).toBe("Tarea");
    // "Comando" no existe en BPMN: no se acepta un tipo de otra notación.
    expect(classifyTypeTask.parse!("comando", { nombre: "x", notation: "bpmn" })).toBe("");
  });

  it("buildPrompt uses empty descripcion fallback when missing", () => {
    const { prompt } = classifyTypeTask.buildPrompt!({ nombre: "Pago Aprobado" });
    expect(prompt).toContain("Pago Aprobado");
    expect(prompt).toContain("(sin descripción)");
  });

  it("parse matches exact type (case-insensitive)", () => {
    expect(classifyTypeTask.parse!("comando")).toBe("Comando");
    expect(classifyTypeTask.parse!('"EVENTO"')).toBe("Evento");
  });

  it("parse matches via includes when not exact", () => {
    expect(classifyTypeTask.parse!("El tipo es: comando")).toBe("Comando");
  });

  it("parse returns empty string when no type matches", () => {
    expect(classifyTypeTask.parse!("xyz no existe")).toBe("");
  });
});

describe("suggestNameTask", () => {
  it("has expected id/tier", () => {
    expect(suggestNameTask.id).toBe("suggest-name");
    expect(suggestNameTask.tier).toBe("light");
    expect(suggestNameTask.maxLocalChars).toBe(800);
  });

  it("buildPrompt interpolates tipo (with descripcion)", () => {
    const { prompt } = suggestNameTask.buildPrompt!({
      tipo: "Comando",
      descripcion: "Acción de registrar reembolso.",
    });
    expect(prompt).toContain("Comando");
    expect(prompt).toContain("Acción de registrar reembolso.");
  });

  it("buildPrompt uses fallback when descripcion missing", () => {
    const { prompt } = suggestNameTask.buildPrompt!({ tipo: "Evento" });
    expect(prompt).toContain("(sin descripción)");
  });

  it("parse strips quotes and a trailing period", () => {
    expect(suggestNameTask.parse!('"Registrar Reembolso."')).toBe("Registrar Reembolso");
    expect(suggestNameTask.parse!("Reembolso Aprobado")).toBe("Reembolso Aprobado");
  });
});

describe("suggestTagsTask", () => {
  it("has expected id/tier", () => {
    expect(suggestTagsTask.id).toBe("suggest-tags");
    expect(suggestTagsTask.tier).toBe("light");
    expect(suggestTagsTask.maxLocalChars).toBe(800);
  });

  it("buildPrompt interpolates tipo and nombre (with descripcion)", () => {
    const { prompt } = suggestTagsTask.buildPrompt!({
      tipo: "Repositorio",
      nombre: "Repositorio de Pedidos",
      descripcion: "Persiste pedidos.",
    });
    expect(prompt).toContain("Repositorio de Pedidos");
    expect(prompt).toContain("Repositorio");
    expect(prompt).toContain("Persiste pedidos.");
  });

  it("buildPrompt uses fallback when descripcion missing", () => {
    const { prompt } = suggestTagsTask.buildPrompt!({ tipo: "Vista", nombre: "Panel" });
    expect(prompt).toContain("(sin descripción)");
  });

  it("parse splits comma/newline/semicolon-separated values into a string[]", () => {
    const result = suggestTagsTask.parse!("Angular, PostgreSQL\nKafka; REST");
    expect(Array.isArray(result)).toBe(true);
    expect(result).toEqual(["Angular", "PostgreSQL", "Kafka", "REST"]);
  });

  it("parse strips surrounding quotes, drops empties and long tags, caps at 6", () => {
    const raw = '"a, , b, ' + "x".repeat(40) + ', c, d, e, f, g, h"';
    const result = suggestTagsTask.parse!(raw);
    // Empty and the 40-char tag are filtered; result capped to 6.
    expect(result).not.toContain("");
    expect(result.every((t) => t.length < 30)).toBe(true);
    expect(result.length).toBeLessThanOrEqual(6);
    expect(result).toEqual(["a", "b", "c", "d", "e", "f"]);
  });
});

describe("suggestNextTask", () => {
  it("has expected id/tier", () => {
    expect(suggestNextTask.id).toBe("suggest-next");
    expect(suggestNextTask.tier).toBe("light");
    expect(suggestNextTask.maxLocalChars).toBe(900);
  });

  it("buildPrompt interpola el elemento y, en la notación por defecto, lista los tipos que el reglamento admite", () => {
    const { prompt } = suggestNextTask.buildPrompt!({
      tipo: "Comando",
      nombre: "Registrar Pago",
      descripcion: "Se registra un pago.",
    });
    expect(prompt).toContain("Registrar Pago");
    expect(prompt).toContain("Comando");
    expect(prompt).toContain("Se registra un pago.");
    // #766: ya no todos los tipos, sólo los que pueden seguir a un Comando.
    expect(DEFAULT_NOTATION_ID).toBe("ddd");
    expect(prompt).toContain("Evento");
    expect(prompt).toContain("Sistema Externo");
    expect(prompt).not.toContain("Raíz de Agregado");
  });

  it("parse cae al tipo por defecto de LA notación, no siempre a 'Evento'", () => {
    expect(suggestNextTask.parse!("zzz | Algo | sigue", { tipo: "Tarea", nombre: "x", notation: "bpmn" }).tipo)
      .toBe("Tarea");
    expect(suggestNextTask.parse!("zzz | Algo | usa", { tipo: "Sistema", nombre: "x", notation: "c4" }).tipo)
      .toBe("Contenedor");
    expect(suggestNextTask.parse!("zzz | Algo | asocia", { tipo: "Clase", nombre: "x", notation: "uml" }).tipo)
      .toBe("Clase");
  });

  it("buildPrompt uses fallback when descripcion missing", () => {
    const { prompt } = suggestNextTask.buildPrompt!({ tipo: "Actor", nombre: "Cliente" });
    expect(prompt).toContain("(sin descripción)");
  });

  it("parse splits TIPO | NOMBRE | RELACION with exact type match", () => {
    const out = suggestNextTask.parse!("Evento | Pago Registrado | produce");
    expect(out).toEqual({ tipo: "Evento", nombre: "Pago Registrado", relacion: "produce" });
  });

  it("parse matches type via includes and lowercases relacion", () => {
    const out = suggestNextTask.parse!("tipo evento aqui | Algo | DISPARA");
    expect(out.tipo).toBe("Evento");
    expect(out.nombre).toBe("Algo");
    expect(out.relacion).toBe("dispara");
  });

  it("parse defaults tipo to 'Evento', nombre to '' and relacion to 'produce' when missing", () => {
    const out = suggestNextTask.parse!("zzz-unknown-type");
    expect(out.tipo).toBe("Evento");
    expect(out.nombre).toBe("");
    expect(out.relacion).toBe("produce");
  });
});

describe("linkLabelTask", () => {
  it("has expected id/tier", () => {
    expect(linkLabelTask.id).toBe("link-label");
    expect(linkLabelTask.tier).toBe("light");
    expect(linkLabelTask.maxLocalChars).toBe(600);
  });

  it("buildPrompt interpolates source and target", () => {
    const { prompt } = linkLabelTask.buildPrompt!({
      sourceName: "Comando A",
      sourceType: "Comando",
      targetName: "Evento B",
      targetType: "Evento",
    });
    expect(prompt).toContain("Comando A");
    expect(prompt).toContain("Evento B");
    expect(prompt).toContain("Comando");
    expect(prompt).toContain("Evento");
  });

  it("parse strips quotes, trailing period and lowercases", () => {
    expect(linkLabelTask.parse!('"Publica Evento."')).toBe("publica evento");
    expect(linkLabelTask.parse!("INVOCA")).toBe("invoca");
  });
});

describe("bigPictureDescTask", () => {
  it("has expected id/tier", () => {
    expect(bigPictureDescTask.id).toBe("bigpicture-description");
    expect(bigPictureDescTask.tier).toBe("light");
    expect(bigPictureDescTask.maxLocalChars).toBe(2000);
  });

  it("buildPrompt interpolates resumen", () => {
    const { prompt, system } = bigPictureDescTask.buildPrompt!({
      resumen: "Actor -> Comando -> Evento",
    });
    expect(prompt).toContain("Actor -> Comando -> Evento");
    expect((system as string).length).toBeGreaterThan(0);
  });

  it("parse strips surrounding quotes", () => {
    expect(bigPictureDescTask.parse!('"un resumen"')).toBe("un resumen");
  });
});

// La IA ordena; la geometría la calcula el layout determinista (specs/002,
// FR-008). Estas pruebas fijan ese contrato: nada de lo que devuelva puede
// introducir grupos nuevos ni perder los existentes.
describe("orderLanesTask", () => {
  const bandas = ["Cotización", "Motor de Enrollment", "Core Bupa"];

  it("es una tarea local (light) y pide los nombres tal cual", () => {
    expect(orderLanesTask.id).toBe("order-lanes");
    expect(orderLanesTask.tier).toBe("light");
    const { prompt } = orderLanesTask.buildPrompt!({ bandas, resumen: "…" });
    for (const b of bandas) expect(prompt).toContain(b);
    expect(prompt).toContain("sin añadir ni inventar");
  });

  it("respeta el orden propuesto cuando los nombres existen", () => {
    const out = orderLanesTask.parse!("Core Bupa | Cotización | Motor de Enrollment", {
      bandas,
      resumen: "",
    });
    expect(out).toEqual(["Core Bupa", "Cotización", "Motor de Enrollment"]);
  });

  it("descarta lo inventado y conserva lo omitido, sin perder ni duplicar", () => {
    const out = orderLanesTask.parse!("Inventado | Core Bupa | core bupa | Otro", {
      bandas,
      resumen: "",
    });
    expect(out).toEqual(["Core Bupa", "Cotización", "Motor de Enrollment"]);
    expect(new Set(out).size).toBe(bandas.length);
  });

  it("una respuesta basura deja el orden original", () => {
    expect(orderLanesTask.parse!("no sé", { bandas, resumen: "" })).toEqual(bandas);
    expect(orderLanesTask.parse!("", { bandas, resumen: "" })).toEqual(bandas);
  });
});

describe("creativeDiagramTask · el diagrama entero en una inferencia (015, #337)", () => {
  it("el prompt lleva el pedido, lo existente, los tipos de la notación y la convención", () => {
    const { prompt, system } = creativeDiagramTask.buildPrompt!({
      pedido: "un MVC de Spring Boot",
      existente: 'flowchart LR\n  a["Web<br><i>Contenedor</i>"]',
      notation: "c4",
    });
    expect(prompt).toContain("un MVC de Spring Boot");
    expect(prompt).toContain('a["Web<br><i>Contenedor</i>"]');
    expect(prompt).toContain("Persona");
    expect(prompt).toContain("Límite de Sistema"); // los contenedores se nombran aparte
    expect(prompt).toContain("<i>Tipo</i>");
    expect(system).toContain("Mermaid");
  });

  it("dice que la vista está vacía cuando no hay nada, y suma los hallazgos del reintento", () => {
    const vacio = creativeDiagramTask.buildPrompt!({ pedido: "x", notation: "c4" }).prompt;
    expect(vacio).toContain("vacía");
    const conHallazgos = creativeDiagramTask.buildPrompt!({
      pedido: "x",
      notation: "c4",
      hallazgos: ['"Mongo": el tipo "Colección" no existe'],
    }).prompt;
    expect(conHallazgos).toContain("Colección");
  });

  it("extrae el flowchart del bloque, con o sin prosa alrededor", () => {
    const conBloque = "Acá va:\n```mermaid\nflowchart LR\n  a-->b\n```\n¿Te sirve?";
    expect(creativeDiagramTask.parse!(conBloque)).toBe("flowchart LR\n  a-->b");
    expect(creativeDiagramTask.parse!("flowchart TD\n  a-->b")).toBe("flowchart TD\n  a-->b");
    // Una respuesta sin diagrama no se convierte en un diagrama inventado.
    expect(creativeDiagramTask.parse!("no sé hacer eso")).toBe("");
  });

  it("es estructurada: en híbrido va a la nube, en local sigue siendo local (§P4)", () => {
    expect(creativeDiagramTask.structured).toBe(true);
    expect(creativeDiagramTask.buildPrompt).toBeTypeOf("function");
  });
});

// #459: el chat de la ficha con la IA de la app (sin Claude Code ni Codex).
import { elementChatTask, ELEMENT_CHAT_MAX_TURNOS } from "@/lib/ai/tasks";

describe("elementChatTask", () => {
  const base = { nombre: "RabbitMQ", tipo: "Sistema Externo", vista: "Modelo", notation: "c4", mensaje: "pulila" };

  it("es light con techo, y el prompt lleva la ficha entera y el mensaje", () => {
    expect(elementChatTask.tier).toBe("light");
    expect(typeof elementChatTask.maxLocalChars).toBe("number");
    const { prompt, system } = elementChatTask.buildPrompt!({
      ...base,
      descripcion: "Broker",
      spec: "## Requisitos\n- FR-001 algo",
      entrantes: ["API de Pedidos"],
      salientes: ["API de Pagos"],
    });
    for (const s of ['"RabbitMQ"', "Sistema Externo", '"Modelo"', "Broker", "FR-001", '"API de Pedidos"', '"API de Pagos"', "HUMANO: pulila"]) {
      expect(prompt).toContain(s);
    }
    expect(system).toMatch(/No podés modificar el diagrama/);
    expect(system).toMatch(/Markdown/);
  });

  it("la fuente viaja resuelta contra la ruta base cuando la hay (#670)", () => {
    const { prompt } = elementChatTask.buildPrompt!({ ...base, fuente: "src/a.ts:3", rutaBase: "/repo" });
    expect(prompt).toContain("FUENTE: /repo/src/a.ts:3");
    expect(prompt).toContain('"/repo"');
    const sinBase = elementChatTask.buildPrompt!({ ...base, fuente: "src/a.ts" }).prompt;
    expect(sinBase).toContain("FUENTE: src/a.ts");
    expect(sinBase).not.toMatch(/ruta base/);
  });

  it("el contexto llamado entra al prompt; sin llamar nada, no hay sección", () => {
    const documentos = [{ name: "repo/src/a.ts", text: "const a = 1;", origen: "referencia" as const }];
    const { prompt } = elementChatTask.buildPrompt!({ ...base, documentos });
    expect(prompt).toContain("repo/src/a.ts");
    expect(prompt).toContain("const a = 1;");
    expect(prompt).toContain("CONTEXTO DE REFERENCIA (complementa el pedido");
    expect(elementChatTask.buildPrompt!({ ...base, documentos: [] }).prompt).not.toContain("CONTEXTO DE REFERENCIA");
  });

  it("sin ficha dice que falta en vez de dejar huecos", () => {
    const { prompt } = elementChatTask.buildPrompt!(base);
    expect(prompt).toContain("(sin descripción)");
    expect(prompt).toContain("(sin spec)");
    expect(prompt).toContain("LA LLAMAN: ninguno");
  });

  it("sólo entran los últimos turnos de la conversación", () => {
    const historial = Array.from({ length: ELEMENT_CHAT_MAX_TURNOS + 3 }, (_, i) => ({
      role: (i % 2 ? "assistant" : "user") as "user" | "assistant",
      text: `turno-${i}`,
    }));
    const { prompt } = elementChatTask.buildPrompt!({ ...base, historial });
    expect(prompt).not.toContain("turno-0");
    expect(prompt).toContain(`turno-${ELEMENT_CHAT_MAX_TURNOS + 2}`);
    expect(elementChatTask.parse!("  hola  ", base as any)).toBe("hola");
  });
});

import { brandFromSiteTask } from "@/lib/ai/tasks";

// Spec 023: la IA mejora el mapeo sólo entre los colores de la página.
describe("brandFromSiteTask", () => {
  const input = {
    url: "https://acme.example",
    candidatos: [
      { color: "0 0% 100%", veces: 9, contextos: ["body · background"] },
      { color: "14 71% 44%", veces: 3, contextos: [".btn · background"] },
    ],
    familias: ["Inter"],
  };

  it("es estructurada y pesada: en híbrido va a la nube, en local corre local", () => {
    expect(brandFromSiteTask.id).toBe("brand-from-site");
    expect(brandFromSiteTask.tier).toBe("heavy");
    expect(brandFromSiteTask.structured).toBe(true);
    const { prompt } = brandFromSiteTask.buildPrompt!(input);
    expect(prompt).toContain('"14 71% 44%" · 3 · .btn · background');
    expect(prompt).toContain("FAMILIAS TIPOGRÁFICAS: Inter");
  });

  it("acepta sólo colores que estaban entre los candidatos y familias de la página", () => {
    const out = brandFromSiteTask.parse!(
      'Claro: {"paper":"0 0% 100%","accent":"1 2% 3%","link":"14 71% 44%","fuente":"Comic Sans","razones":"x"}',
      input
    );
    expect(out).toEqual({ paper: "0 0% 100%", ink: undefined, muted: undefined, accent: undefined, link: "14 71% 44%", fuente: undefined, razones: "x" });
  });

  it("sin JSON, con JSON roto, todo descartado o sin input devuelve null", () => {
    expect(brandFromSiteTask.parse!("no hay json", input)).toBeNull();
    expect(brandFromSiteTask.parse!("{roto", input)).toBeNull();
    expect(brandFromSiteTask.parse!('{"accent":"9 9% 9%"}', input)).toBeNull();
    expect(brandFromSiteTask.parse!('{"paper":"0 0% 100%"}', undefined)).toBeNull();
  });

  it("recorta las razones a 200 caracteres", () => {
    const out = brandFromSiteTask.parse!(`{"paper":"0 0% 100%","razones":"${"a".repeat(300)}"}`, input);
    expect(out?.razones).toHaveLength(200);
  });
});

// Spec 027 · T27 (FR-034, R-07): la IA elige el significado DE LA LISTA.
describe("suggestPredicateTask", () => {
  const compatibles = [
    { id: "dispara", etiqueta: "dispara", descripcion: "El comando deja el evento" },
    { id: "relacionado_con", etiqueta: "relacionado con" },
  ];
  const entrada = {
    etiqueta: "cierra",
    origen: { nombre: "Pagar", tipo: "Comando" },
    destino: { nombre: "Pagado", tipo: "Evento" },
    compatibles,
    notation: "ddd",
  };

  it("es light y structured, con techo local, y el prompt lista sólo los compatibles", () => {
    expect(suggestPredicateTask).toMatchObject({ id: "suggest-predicate", tier: "light", structured: true, maxLocalChars: 1500 });
    const { prompt } = suggestPredicateTask.buildPrompt!(entrada);
    expect(prompt).toContain("- dispara: dispara — El comando deja el evento");
    expect(prompt).toContain("rotulada «cierra»");
    expect(prompt).not.toContain("activa");
  });

  it("acepta un id de la lista, con su razón", () => {
    expect(suggestPredicateTask.parse!('{"predicado":"dispara","razon":"deja el hecho"}', entrada)).toEqual({
      predicado: "dispara",
      razon: "deja el hecho",
    });
  });

  it("descarta lo que no está en la lista; rescata un id dicho en prosa", () => {
    expect(parseSugerenciaPredicado('{"predicado":"activa","razon":"x"}', compatibles)).toBeNull();
    // La razón menciona un id de la lista: igual se descarta, la IA no lo eligió.
    expect(parseSugerenciaPredicado('{"predicado":"activa","razon":"porque dispara el evento"}', compatibles)).toBeNull();
    expect(parseSugerenciaPredicado("Yo diría que dispara.", compatibles)).toEqual({ predicado: "dispara", razon: "" });
    expect(parseSugerenciaPredicado("ni idea", compatibles)).toBeNull();
    expect(parseSugerenciaPredicado('{"predicado": roto', compatibles)).toBeNull();
  });
});

// Spec 027 · T30 (FR-034, FR-038): la IA propone vínculos SÓLO con candidatos de la lista.
describe("suggestEquivalencesTask", () => {
  const candidatos = [
    { id: "c4/pagos", nombre: "Pagos", tipo: "Sistema", vista: "Paisaje" },
    { id: "c4/db", nombre: "PagosDB", tipo: "Base de Datos", vista: "Paisaje" },
  ];
  const entrada = { elemento: { id: "es/cobros", nombre: "Cobros", tipo: "Contexto Delimitado", vista: "Event Storming" }, candidatos };

  it("light y structured, con techo local; el prompt lista los candidatos", () => {
    expect(suggestEquivalencesTask).toMatchObject({ id: "suggest-equivalences", tier: "light", structured: true, maxLocalChars: 2000 });
    expect(suggestEquivalencesTask.buildPrompt!(entrada).prompt).toContain("- c4/pagos: «Pagos» (Sistema) en «Paisaje»");
  });

  it("acepta pares de la lista y descarta lo inventado, lo repetido y los tipos raros", () => {
    const raw = JSON.stringify({
      pares: [
        { candidato: "c4/pagos", tipo: "realiza", razon: "el sistema cubre el contexto" },
        { candidato: "c4/pagos", tipo: "es_mismo_que", razon: "repetido" },
        { candidato: "c4/inventado", tipo: "realiza" },
        { candidato: "c4/db", tipo: "parecido" },
      ],
    });
    expect(suggestEquivalencesTask.parse!(raw, entrada)).toEqual([{ candidato: "c4/pagos", tipo: "realiza", razon: "el sistema cubre el contexto" }]);
    expect(parsePares("no sé", candidatos)).toEqual([]);
    expect(parsePares('{"pares": roto', candidatos)).toEqual([]);
  });
});

// Spec 027 · T33 (FR-034, FR-036): la IA PROPONE hechos con cita; no aplica nada.
describe("proposeFactsTask", () => {
  const entrada = { fragmento: "Cuando el cliente paga, se registra el pago.", fuente: "docs/pedidos.md", notation: "ddd", existentes: ["Pagar"] };

  it("heavy y structured; el prompt trae tipos, predicados, existentes y el fragmento", () => {
    expect(proposeFactsTask).toMatchObject({ id: "propose-facts", tier: "heavy", structured: true });
    const { prompt } = proposeFactsTask.buildPrompt!(entrada);
    expect(prompt).toContain("- dispara: dispara — command → event");
    expect(prompt).toContain("Ya existen (reusá estos nombres tal cual): Pagar.");
    expect(prompt).toContain("Cuando el cliente paga");
  });

  it("parse: sólo hechos completos; sin JSON, nada", () => {
    const raw = JSON.stringify({
      hechos: [
        { s: "Pagar", p: "dispara", o: "PagoRegistrado", cita: "se registra el pago" },
        { s: "PagoRegistrado", p: "es", o: "Evento" },
        { s: "", p: "es", o: "Evento" },
        "basura",
      ],
    });
    expect(proposeFactsTask.parse!(raw, entrada)).toEqual([
      { s: "Pagar", p: "dispara", o: "PagoRegistrado", cita: "se registra el pago" },
      { s: "PagoRegistrado", p: "es", o: "Evento", cita: "" },
    ]);
    expect(parseHechosPropuestos("no puedo")).toEqual([]);
    expect(parseHechosPropuestos('{"hechos": roto')).toEqual([]);
  });
});

// #766: el reglamento de la notación acota lo que la IA puede proponer.
describe("suggestNextTask con la ontología", () => {
  it("el prompt ofrece sólo los tipos que el reglamento admite después del elemento", () => {
    const { prompt } = suggestNextTask.buildPrompt!({ tipo: "Evento", nombre: "Pago Realizado", notation: "ddd" });
    expect(prompt).toContain("Política");
    expect(prompt).toContain("activa");
    expect(prompt).not.toContain("Raíz de Agregado");
  });

  it("parse descarta un tipo que el reglamento no admite y usa el admitido", () => {
    const out = suggestNextTask.parse!("Comando | Cobrar | emite", { tipo: "Evento", nombre: "Pago Realizado", notation: "ddd" });
    expect(out.tipo).toBe("Política");
    expect(out.nombre).toBe("Cobrar");
  });

  it("la relación sale del predicado que une los tipos, no de lo que diga el modelo", () => {
    const out = suggestNextTask.parse!("Evento | Pago Registrado | produce", { tipo: "Comando", nombre: "Pagar", notation: "ddd" });
    expect(out).toEqual({ tipo: "Evento", nombre: "Pago Registrado", relacion: "dispara" });
  });

  it("sin predicados específicos (notación general) se ofrece la lista completa, como antes", () => {
    const { prompt } = suggestNextTask.buildPrompt!({ tipo: "Rectángulo", nombre: "Caja", notation: "general" });
    for (const t of notationTypes("general")) expect(prompt).toContain(t);
  });
});

describe("linkLabelTask con la ontología", () => {
  it("si el par admite un solo significado, lo resuelve sin modelo", () => {
    expect(linkLabelTask.resolver!({ sourceName: "Pagar", sourceType: "Comando", targetName: "Pagado", targetType: "Evento", notation: "ddd" })).toBe("dispara");
  });

  it("si admite varios, no resuelve y el prompt los ofrece", () => {
    const i = { sourceName: "Ana", sourceType: "Persona", targetName: "PagosDB", targetType: "Base de Datos", notation: "c4" };
    expect(linkLabelTask.resolver!(i)).toBeNull();
    const { prompt } = linkLabelTask.buildPrompt!(i);
    expect(prompt).toContain("lee de");
    expect(prompt).toContain("escribe en");
  });
});
