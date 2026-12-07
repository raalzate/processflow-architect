/**
 * Retroalimentación sobre una vista (#806): las piezas puras del modo `refinar`.
 * El recorrido completo está en `builder-smoke.test.ts`; acá, cada parte sola.
 */
import { describe, it, expect, vi } from "vitest";
import { cambiosDeVista, resumenDeCambios, runCreative, sinCambios } from "../builder-creative";
import { diceQueNoTieneHerramientas } from "../builder-agent";
import { planEditorCall } from "../builder-editor";
import { classifyIntent } from "../builder-intent";
import { intentTask, refineDiagramTask } from "../tasks";
import { notationTypes } from "../../notations";
import type { GraphData } from "../../types";

const nodo = (id: string, nombre: string, tipo: string) =>
  ({ id, nombre, tipo_elemento: tipo, estado_comparativo: "nuevo" }) as any;

const grafo = (nodos: any[], aristas: any[]): GraphData =>
  ({
    nombre_proyecto: "Modelo",
    version: "1.0.0",
    notation: "c4",
    fecha_analisis: "2026-12-06",
    big_picture: { descripcion: "", hotspots: [], nodos, aristas },
    agregados: [],
    read_models: [],
    politicas_inter_agregados: [],
    responsables: [],
    notas: "",
    transcript: "",
  }) as any;

const actual = () =>
  grafo(
    [nodo("app", "Servicio de pedidos", "Contenedor"), nodo("db", "Base de datos", "Base de Datos")],
    [{ fuente: "app", destino: "db", descripcion: "lee y escribe" }]
  );

const CORREGIDO = [
  "flowchart LR",
  '  app["Servicio de pedidos<br><i>Contenedor</i>"]',
  '  pg[("PostgreSQL<br><i>Base de Datos</i>")]',
  '  app -->|"lee y escribe"| pg',
].join("\n");

describe("qué cambió entre dos estados de la vista", () => {
  it("compara por nombre: lo que entra, lo que sale y sus relaciones", () => {
    const despues = grafo(
      [nodo("x1", "Servicio de pedidos", "Contenedor"), nodo("x2", "PostgreSQL", "Base de Datos")],
      [{ fuente: "x1", destino: "x2", descripcion: "lee y escribe" }]
    );
    const c = cambiosDeVista(actual(), despues);
    expect(c.agregados).toEqual(["PostgreSQL"]);
    expect(c.quitados).toEqual(["Base de datos"]);
    expect(c.relacionesNuevas).toEqual(["Servicio de pedidos → PostgreSQL"]);
    expect(c.relacionesQuitadas).toEqual(["Servicio de pedidos → Base de datos"]);
    expect(sinCambios(c)).toBe(false);
  });

  it("los mismos nombres con otros ids no son un cambio", () => {
    const despues = grafo(
      [nodo("a", "Servicio de pedidos", "Contenedor"), nodo("b", "Base de datos", "Base de Datos")],
      [{ fuente: "a", destino: "b", descripcion: "lee y escribe" }]
    );
    expect(sinCambios(cambiosDeVista(actual(), despues))).toBe(true);
  });

  it("el resumen nombra la vista y sólo las secciones que tienen algo", () => {
    const texto = resumenDeCambios(
      { agregados: ["PostgreSQL"], quitados: [], relacionesNuevas: [], relacionesQuitadas: [] },
      "Modelo"
    );
    expect(texto).toContain('Actualicé la vista "Modelo"');
    expect(texto).toContain('Agregué: "PostgreSQL"');
    expect(texto).not.toMatch(/Quité|Relaciones/);
  });
});

describe("runCreative en modo refinar", () => {
  const vista = () => ({ nombre: "Modelo", notation: "c4" as const, graph: actual() });

  it("pide el diagrama corregido con lo que hay y el hilo, lo aplica sin confirmar y avisa que quita", async () => {
    const refinar = vi.fn().mockResolvedValue(CORREGIDO);
    const generar = vi.fn();
    const aplicar = vi.fn().mockResolvedValue({ ok: true, texto: "ok" });
    const historial = [{ role: "user", content: "hacé un servicio con su base" }];
    const r = await runCreative({ pedido: "mejor con postgres", vista: vista(), refinar: { historial } }, { generar, refinar, aplicar });

    expect(generar).not.toHaveBeenCalled();
    expect(refinar.mock.calls[0][0]).toMatchObject({ correccion: "mejor con postgres", notation: "c4", historial });
    expect(refinar.mock.calls[0][0].existente).toContain("Base de datos");
    expect(r.kind).toBe("listo");
    expect(aplicar).toHaveBeenCalledTimes(1);
    expect(aplicar.mock.calls[0][2]).toEqual({ quita: true });
    if (r.kind === "listo") {
      expect(r.cambios?.agregados).toEqual(["PostgreSQL"]);
      expect(r.reply).toContain('Quité: "Base de datos"');
    }
  });

  it("una corrección que sólo suma no pide permiso para quitar", async () => {
    const suma = [
      "flowchart LR",
      '  app["Servicio de pedidos<br><i>Contenedor</i>"]',
      '  db[("Base de datos<br><i>Base de Datos</i>")]',
      '  cache[("Caché<br><i>Base de Datos</i>")]',
      '  app -->|"lee y escribe"| db',
      '  app -->|"consulta"| cache',
    ].join("\n");
    const aplicar = vi.fn().mockResolvedValue({ ok: true, texto: "ok" });
    await runCreative({ pedido: "le falta una caché", vista: vista(), refinar: {} }, { generar: vi.fn(), refinar: async () => suma, aplicar });
    expect(aplicar.mock.calls[0][2]).toEqual({ quita: false });
  });

  /** #808: Codex devolvía el diagrama tal cual, sin la corrección, y la corrida se rendía al primer intento. */
  const IGUAL = [
    "flowchart LR",
    '  app["Servicio de pedidos<br><i>Contenedor</i>"]',
    '  db[("Base de datos<br><i>Base de Datos</i>")]',
    '  app -->|"lee y escribe"| db',
  ].join("\n");

  it("si el modelo devuelve el diagrama igual, se le dice y se reintenta una vez (#808)", async () => {
    const refinar = vi.fn().mockResolvedValueOnce(IGUAL).mockResolvedValueOnce(CORREGIDO);
    const aplicar = vi.fn().mockResolvedValue({ ok: true, texto: "ok" });
    const r = await runCreative({ pedido: "usar postgres", vista: vista(), refinar: {} }, { generar: vi.fn(), refinar, aplicar });

    expect(refinar).toHaveBeenCalledTimes(2);
    expect(refinar.mock.calls[0][0].hallazgos).toBeUndefined();
    expect(refinar.mock.calls[1][0].hallazgos?.join(" ")).toMatch(/IGUAL/);
    expect(r.kind).toBe("listo");
    expect(aplicar).toHaveBeenCalledTimes(1);
    // El aviso del reintento era para el modelo: no se le cuenta al humano como pendiente.
    if (r.kind === "listo") expect(r.reply).not.toMatch(/IGUAL|Quedó por revisar/);
  });

  it("si el segundo intento también vuelve igual, no toca la vista y lo dice (#808)", async () => {
    const refinar = vi.fn().mockResolvedValue(IGUAL);
    const aplicar = vi.fn();
    const r = await runCreative({ pedido: "usar postgres", vista: vista(), refinar: {} }, { generar: vi.fn(), refinar, aplicar });

    expect(refinar).toHaveBeenCalledTimes(2);
    expect(aplicar).not.toHaveBeenCalled();
    expect(r).toMatchObject({ kind: "error", reply: expect.stringMatching(/no toqué la vista/) });
  });

  it("si la app rechaza el cambio, se informa y no se da por hecho", async () => {
    const aplicar = vi.fn().mockResolvedValue({ ok: false, texto: "la vista está bloqueada" });
    const r = await runCreative({ pedido: "mejor con postgres", vista: vista(), refinar: {} }, { generar: vi.fn(), refinar: async () => CORREGIDO, aplicar });
    expect(r).toMatchObject({ kind: "error", reply: "No pude aplicar la corrección: la vista está bloqueada" });
  });

  it("sin nada dibujado, refinar es proponer: usa el generador de siempre", async () => {
    const generar = vi.fn().mockResolvedValue(CORREGIDO);
    const refinar = vi.fn();
    const aplicar = vi.fn().mockResolvedValue({ ok: true, texto: "ok" });
    await runCreative({ pedido: "usar postgres", vista: { nombre: "Modelo", notation: "c4", graph: null }, refinar: {} }, { generar, refinar, aplicar });
    expect(refinar).not.toHaveBeenCalled();
    expect(generar).toHaveBeenCalledTimes(1);
  });
});

describe("refineDiagramTask", () => {
  it("el prompt lleva la corrección, el diagrama actual, el hilo y la consigna de conservar", () => {
    const { prompt, system } = refineDiagramTask.buildPrompt!({
      correccion: "para esa vista usar ECS con fargate y postgres",
      existente: 'flowchart LR\n  a["RDS<br><i>Base de Datos</i>"]',
      notation: "c4",
      historial: [{ role: "assistant", content: "Listo: publiqué tres capas." }],
    });
    expect(prompt).toContain("CORRECCIÓN DEL HUMANO: para esa vista usar ECS con fargate y postgres");
    expect(prompt).toContain("RDS");
    expect(prompt).toContain("AGENTE: Listo: publiqué tres capas.");
    expect(prompt).toMatch(/queda IGUAL/);
    expect(prompt).toContain("<i>Tipo</i>");
    // #808: una tecnología sin tipo propio va en el nombre; devolverlo igual es no haberlo hecho.
    expect(prompt).toMatch(/en el NOMBRE/);
    expect(prompt).toMatch(/DISTINTO del actual/);
    // Un CLI agéntico no tiene que salir a buscar herramientas para esto.
    expect(system).toMatch(/No tenés herramientas ni hace falta/);
  });

  it("devuelve el flowchart aunque venga envuelto en prosa", () => {
    expect(refineDiagramTask.parse!("Acá va:\n```mermaid\nflowchart LR\n  a --> b\n```\nListo.")).toBe("flowchart LR\n  a --> b");
    expect(refineDiagramTask.parse!("No puedo hacerlo.")).toBe("");
  });

  it("el desempate conoce la intención refinar", () => {
    const { prompt, system } = intentTask.buildPrompt!({ mensaje: "le falta una caché", vista: { elementos: 5 } });
    expect(prompt).toContain("refinar");
    expect(system).toMatch(/- refinar:/);
    expect(intentTask.parse!('{"intencion":"refinar","motivo":"pide una mejora"}').modo).toBe("refinar");
  });
});

describe("el modelo que cree que las herramientas son suyas", () => {
  it("reconoce el aviso, venga como pregunta JSON o como prosa", () => {
    expect(
      diceQueNoTieneHerramientas(
        '{"pregunta":"No tengo disponibles las herramientas de Processflow Architect en esta sesión. ¿Podés habilitarlas?","opciones":["Habilitar Processflow","Dejarlo para después"]}'
      )
    ).toBe(true);
    expect(diceQueNoTieneHerramientas("No cuento con las herramientas necesarias para modificar la vista.")).toBe(true);
    expect(diceQueNoTieneHerramientas("Las herramientas de Processflow no están disponibles acá.")).toBe(true);
  });

  it("no confunde una llamada ni una pregunta legítima con ese aviso", () => {
    expect(diceQueNoTieneHerramientas('{"tool":"list_views","args":{}}')).toBe(false);
    expect(diceQueNoTieneHerramientas('{"pregunta":"¿En qué vista lo agrego?","opciones":["Modelo","Pagos"]}')).toBe(false);
    expect(diceQueNoTieneHerramientas('{"final":"Agregué la caché."}')).toBe(false);
  });
});

describe("el editor escucha lo que se le dijo", () => {
  const tipos = notationTypes("c4", { includeContainers: true });
  const plan = (mensaje: string) =>
    planEditorCall(classifyIntent(mensaje, { elementos: 2, tipos, nombre: "Modelo" }), actual(), mensaje, "Modelo");

  it("el artículo de la frase no es parte del nombre", () => {
    const p = plan("conectá el servicio de pedidos con la base de datos");
    expect(p).toMatchObject({ kind: "llamada", call: { tool: "add_view_edge", args: { from: "Servicio de pedidos", to: "Base de datos" } } });
  });

  it("«agregá una caché entre A y B» no es una flecha de A a B", () => {
    const p = plan("agregá una caché entre el servicio de pedidos y la base de datos");
    expect(p).toMatchObject({ kind: "sin-plan", motivo: expect.stringMatching(/intercalar/) });
  });

  it("«cambiá la base a postgres» no pregunta «¿cuál querías?»: no tiene atajo y se dice", () => {
    expect(plan("cambiá la base a postgres").kind).toBe("sin-plan");
  });
});
