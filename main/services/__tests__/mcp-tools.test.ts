import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { PRESUPUESTO_MS as PRESUPUESTO_DISENO_MS } from "../../../src/lib/layout/agente/disenador";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { registerProcessflowTools } from "../mcp-tools";
import { getNotation, typesWithRole } from "../../../src/lib/notations";

/**
 * Descripciones (`.describe()`) de un esquema zod y de todo lo que envuelve:
 * optional, default, pipe/preprocess, array, object. zod 4 no las serializa
 * con JSON.stringify, así que se recorren por la API pública.
 */
function descripcionesDe(schema: unknown, vistos = new Set<unknown>()): string[] {
  if (!schema || typeof schema !== "object" || vistos.has(schema)) return [];
  vistos.add(schema);
  const s = schema as any;
  const out: string[] = [];
  if (typeof s.description === "string") out.push(s.description);
  const d = s.def ?? s._def ?? {};
  for (const hijo of [d.innerType, d.in, d.out, d.element, d.wrapped, d.schema]) out.push(...descripcionesDe(hijo, vistos));
  const shape = d.shape ?? (s.shape && typeof s.shape === "object" ? s.shape : undefined);
  const campos = shape ?? (s.safeParse ? undefined : s);
  if (campos && typeof campos === "object") for (const v of Object.values(campos)) out.push(...descripcionesDe(v, vistos));
  return out;
}

/** Server MCP falso: captura las herramientas registradas (nombre → handler). */
function fakeServer() {
  const tools = new Map<string, { def: any; handler: (args: any) => Promise<any> }>();
  return {
    server: { registerTool: (name: string, def: any, handler: any) => tools.set(name, { def, handler }) } as any,
    tools,
  };
}

describe("registerProcessflowTools · export_mermaid_view", () => {
  it("NO registra la herramienta si falta exportMermaidToApp", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x" });
    expect(tools.has("export_mermaid_view")).toBe(false);
  });

  it("registra la herramienta y entrega el código Mermaid al callback", async () => {
    const { server, tools } = fakeServer();
    let captured: { name: string; code: string } | null = null;
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      exportMermaidToApp: async (name, code) => {
        captured = { name, code };
        return true;
      },
    });

    expect(tools.has("export_mermaid_view")).toBe(true);
    const res = await tools.get("export_mermaid_view")!.handler({
      name: "Demo",
      code: "sequenceDiagram\n  U->>S: hola",
    });
    expect(captured).toEqual({ name: "Demo", code: "sequenceDiagram\n  U->>S: hola" });
    expect(res.content[0].text).toContain("✅");
    expect(res.isError).toBeUndefined();
  });

  it("falla (isError) si el código está vacío", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x", exportMermaidToApp: async () => true });
    const res = await tools.get("export_mermaid_view")!.handler({ name: "X", code: "   " });
    expect(res.isError).toBe(true);
  });

  it("devuelve error si la ventana no está disponible (callback → false)", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x", exportMermaidToApp: async () => false });
    const res = await tools.get("export_mermaid_view")!.handler({ name: "X", code: "flowchart TD\n A-->B" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("ventana activa");
  });
});

// -----------------------------------------------------------------------------
// El arnés del agente externo: ingesta del estado, trazabilidad a la fuente,
// ambigüedades registradas, calidad y paquete de revisión antes de exportar.
// -----------------------------------------------------------------------------

let workspace = "";
let projectDir = "";

beforeEach(async () => {
  workspace = await fs.mkdtemp(path.join(os.tmpdir(), "pf-ws-"));
  projectDir = await fs.mkdtemp(path.join(os.tmpdir(), "pf-proj-"));
});
afterEach(async () => {
  await fs.rm(workspace, { recursive: true, force: true });
  await fs.rm(projectDir, { recursive: true, force: true });
});

/** Herramientas registradas contra un workspace temporal. */
function toolsFor(opts: Record<string, unknown> = {}) {
  const { server, tools } = fakeServer();
  registerProcessflowTools(server, { workspace, ...opts } as any);
  const call = (name: string, args: any = {}) => tools.get(name)!.handler(args);
  const textOf = async (name: string, args: any = {}) => (await call(name, args)).content[0].text as string;
  return { tools, call, textOf };
}

const tipo = (notation: string, role: Parameters<typeof typesWithRole>[1]) =>
  typesWithRole(notation, role)[0];

describe("get_app_state", () => {
  it("sin estado publicado explica las implicaciones (modo stdio)", async () => {
    const { textOf } = toolsFor();
    const out = await textOf("get_app_state");
    expect(out).toContain("export_as_view");
  });

  it("sirve el retrato publicado por el renderer", async () => {
    const { textOf } = toolsFor({
      getAppState: () => ({
        projectName: "Aurora",
        notation: "bpmn",
        counts: { containers: 2, nodes: 9, edges: 8 },
        views: [{ id: "v1", name: "Proceso de pago", kind: "graph", notation: "bpmn", elements: 9 }],
        viewsLimit: 50,
        projects: ["Aurora"],
        updatedAt: "2026-08-14T10:00:00.000Z",
      }),
    });
    const out = await textOf("get_app_state");
    expect(out).toContain("Aurora");
    expect(out).toContain("Proceso de pago");
    // Dice lo que hace hoy: actualizar fusionando, no reemplazar (#533).
    expect(out).toContain("ACTUALIZA el proyecto activo");
  });
});

describe("trazabilidad y ambigüedades", () => {
  /** DDD mínimo con cadena Comando → Evento y cita de la fuente. */
  async function diagramaConFuente(t: ReturnType<typeof toolsFor>) {
    const created = await t.textOf("create_diagram", { name: "Ventas", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_container", {
      diagramId: id,
      name: "Pagos",
      type: tipo("ddd", "context"),
      source: "PRD §4",
    });
    await t.call("add_node", {
      diagramId: id,
      id: "cmd",
      name: "Pagar Pedido",
      type: tipo("ddd", "command"),
      container: "Pagos",
      source: "PRD §4.2 (p. 11)",
    });
    await t.call("add_node", {
      diagramId: id,
      id: "evt",
      name: "Pago Confirmado",
      type: tipo("ddd", "event"),
      container: "Pagos",
      source: "PRD §4.2 (p. 11)",
    });
    await t.call("add_edge", { diagramId: id, from: "cmd", to: "evt", label: "dispara" });
    return id;
  }

  it("la cita viaja al .json exportado y a la tabla de revisión", async () => {
    const t = toolsFor();
    const id = await diagramaConFuente(t);

    const review = await t.textOf("review_diagram", { diagramId: id, sourceLabel: "PRD Aurora v3" });
    expect(review).toContain("PRD Aurora v3");
    expect(review).toContain("Elemento ← fuente");
    expect(review).toContain("PRD §4.2 (p. 11)");
    expect(review).toContain("Listo para exportar");

    await t.call("export_to_app", { diagramId: id });
    const graph = JSON.parse(await fs.readFile(path.join(workspace, `${id}.json`), "utf8"));
    const nodo = graph.agregados[0].nodos.find((n: any) => n.id === "cmd");
    expect(nodo.fuente).toBe("PRD §4.2 (p. 11)");
    expect(nodo.descripcion ?? "").not.toContain("Fuente:");
  });

  it("registra, resuelve y entrega las ambigüedades al humano", async () => {
    const t = toolsFor();
    const id = await diagramaConFuente(t);

    const rec = await t.textOf("record_ambiguity", {
      diagramId: id,
      question: "¿Quién aprueba el reembolso?",
      options: ["Tesorería", "Gerencia"],
      affects: "Responsable de la tarea de aprobación",
    });
    const ambId = /id="([^"]+)"/.exec(rec)![1];
    expect(await t.textOf("review_diagram", { diagramId: id })).toContain("Pendiente en la fuente");

    await t.call("resolve_ambiguity", { diagramId: id, id: ambId, resolution: "Tesorería" });
    const review = await t.textOf("review_diagram", { diagramId: id });
    expect(review).toContain("Decisiones tomadas");
    expect(review).toContain("Tesorería");

    // Y llega a la app: las notas del proyecto exportado las llevan.
    await t.call("export_to_app", { diagramId: id });
    const graph = JSON.parse(await fs.readFile(path.join(workspace, `${id}.json`), "utf8"));
    expect(graph.notas).toContain("¿Quién aprueba el reembolso?");
  });

  it("resolve_ambiguity con id desconocido devuelve error accionable", async () => {
    const t = toolsFor();
    const id = await diagramaConFuente(t);
    const res = await t.call("resolve_ambiguity", { diagramId: id, id: "nope", resolution: "x" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("No hay una ambigüedad");
  });
});

describe("validate_diagram · calidad de modelado", () => {
  it("reporta las ramas de compuerta sin condición y bloquea la revisión", async () => {
    const t = toolsFor();
    const created = await t.textOf("create_diagram", { name: "Proceso", notation: "bpmn" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_node", { diagramId: id, id: "ini", name: "Pedido recibido", type: tipo("bpmn", "start") });
    await t.call("add_node", { diagramId: id, id: "t1", name: "Revisar pedido", type: tipo("bpmn", "task") });
    await t.call("add_node", { diagramId: id, id: "gw", name: "¿Hay stock?", type: tipo("bpmn", "gateway") });
    await t.call("add_node", { diagramId: id, id: "fin", name: "Fin", type: tipo("bpmn", "end") });
    await t.call("add_edge", { diagramId: id, from: "ini", to: "t1", label: "inicia" });
    await t.call("add_edge", { diagramId: id, from: "t1", to: "gw", label: "evalúa" });
    await t.call("add_edge", { diagramId: id, from: "gw", to: "fin" });
    await t.call("add_edge", { diagramId: id, from: "gw", to: "t1" });

    const out = await t.textOf("validate_diagram", { diagramId: id });
    expect(out).toContain("Calidad de modelado");
    expect(out).toContain("RAMAS");
    expect(await t.textOf("review_diagram", { diagramId: id })).toContain("No exportes todavía");
  });
});

describe("update_element / update_edge", () => {
  it("acorta nombre y etiqueta sin perder relaciones ni id", async () => {
    const t = toolsFor();
    const created = await t.textOf("create_diagram", { name: "Ventas", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_node", {
      diagramId: id,
      id: "cmd",
      name: "Registrar el medio de pago del titular",
      type: tipo("ddd", "command"),
    });
    await t.call("add_node", { diagramId: id, id: "evt", name: "Medio registrado", type: tipo("ddd", "event") });
    await t.call("add_edge", {
      diagramId: id,
      from: "cmd",
      to: "evt",
      label: "registra tarjeta o cuenta y compensa [HTTPS/JSON]",
    });

    expect(await t.textOf("validate_diagram", { diagramId: id })).toMatch(/NOMBRE-LARGO|ETIQUETA-LARGA/);

    await t.call("update_element", {
      diagramId: id,
      id: "cmd",
      name: "Registrar medio pago",
      description: "Nombre completo: Registrar el medio de pago del titular.",
    });
    await t.call("update_edge", { diagramId: id, from: "cmd", to: "evt", label: "registra medio [HTTPS]" });

    const out = await t.textOf("validate_diagram", { diagramId: id });
    expect(out).not.toContain("NOMBRE-LARGO");
    expect(out).not.toContain("ETIQUETA-LARGA");
    // La relación sigue en pie y el detalle no se perdió.
    const review = await t.textOf("review_diagram", { diagramId: id });
    expect(review).toContain("Registrar medio pago");
    expect(review).toContain("Nombre completo");
  });

  it("devuelve error accionable si el elemento o la relación no existen", async () => {
    const t = toolsFor();
    const created = await t.textOf("create_diagram", { name: "X", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    const a = await t.call("update_element", { diagramId: id, id: "nope", name: "X" });
    expect(a.isError).toBe(true);
    const b = await t.call("update_edge", { diagramId: id, from: "a", to: "b", label: "x" });
    expect(b.isError).toBe(true);
  });
});

describe("relayout_diagram", () => {
  it("rehace la geometría de un diagrama con posiciones viejas guardadas", async () => {
    const t = toolsFor();
    const created = await t.textOf("create_diagram", { name: "Proceso", notation: "bpmn" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_container", { diagramId: id, name: "A", type: tipo("bpmn", "pool") });
    await t.call("add_node", { diagramId: id, id: "ini", name: "Inicio", type: tipo("bpmn", "start"), container: "A" });
    await t.call("add_node", { diagramId: id, id: "t1", name: "Revisar", type: tipo("bpmn", "task"), container: "A" });
    await t.call("add_node", { diagramId: id, id: "fin", name: "Fin", type: tipo("bpmn", "end"), container: "A" });
    await t.call("add_edge", { diagramId: id, from: "ini", to: "t1", label: "inicia" });
    await t.call("add_edge", { diagramId: id, from: "t1", to: "fin", label: "cierra" });

    // Simula un modelo guardado con la disposición vieja (todo en x=9999).
    const file = path.join(workspace, ".processflow", "diagrams", `${id}.json`);
    const viejo = JSON.parse(await fs.readFile(file, "utf8"));
    viejo.nodes = viejo.nodes.map((n: any) => ({ ...n, x: 9999, y: 9999, width: 999 }));
    await fs.writeFile(file, JSON.stringify(viejo), "utf8");

    const out = await t.textOf("relayout_diagram", { diagramId: id });
    expect(out).toContain("Layout rehecho");
    expect(out).toMatch(/Lienzo: \d+×\d+ px/);

    const nuevo = JSON.parse(await fs.readFile(file, "utf8"));
    expect(nuevo.nodes.every((n: any) => n.x !== 9999)).toBe(true);
    // Semántica intacta.
    expect(nuevo.nodes.map((n: any) => n.id).sort()).toEqual(
      viejo.nodes.map((n: any) => n.id).sort()
    );
    expect(nuevo.edges).toEqual(viejo.edges);
  });

  it("con strategy=auto elige el asesor y la respuesta dice por qué", async () => {
    const t = toolsFor();
    const created = await t.textOf("create_diagram", { name: "Árbol", notation: "c4" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    for (const n of ["raiz", "a", "b", "c", "d"])
      await t.call("add_node", { diagramId: id, id: n, name: n, type: tipo("c4", "system") });
    for (const [from, to] of [["raiz", "a"], ["raiz", "b"], ["a", "c"], ["a", "d"]])
      await t.call("add_edge", { diagramId: id, from, to, label: "contiene" });

    const out = await t.textOf("relayout_diagram", { diagramId: id, strategy: "auto" });
    expect(out).toMatch(/Disposición: \w+ · jerarquia\./);
    expect(out).toContain("Elegida por el asesor:");

    // Lo guardado es la estrategia concreta: repetir sin argumentos la reproduce.
    const file = path.join(workspace, ".processflow", "diagrams", `${id}.json`);
    expect(JSON.parse(await fs.readFile(file, "utf8")).meta.layout.strategy).toBe("jerarquia");
  });
});

describe("export_as_view replace no pierde relaciones en silencio (#636)", () => {
  const vistaActual = {
    nombre_proyecto: "P",
    version: "1",
    fecha_analisis: "x",
    notation: "c4",
    big_picture: {
      descripcion: "",
      hotspots: [],
      nodos: [
        { id: "web", nombre: "Web", tipo_elemento: "Contenedor", estado_comparativo: "existente" },
        { id: "api", nombre: "API", tipo_elemento: "Contenedor", estado_comparativo: "existente" },
      ],
      aristas: [{ fuente: "web", destino: "api", descripcion: "llama" }],
    },
    agregados: [],
    read_models: [],
    responsables: [],
    notas: "",
    transcript: "",
  };
  const entregas: unknown[] = [];
  const t = () =>
    toolsFor({
      getAppState: () => ({ projectName: "P", views: [{ id: "v1", name: "Contenedores", kind: "graph", notation: "c4" }] }),
      readApp: async () => ({ ok: true, project: "P", kind: "view", view: { name: "Contenedores", kind: "graph", notation: "c4", elements: 2, graph: vistaActual } }),
      exportViewToApp: async (...args: unknown[]) => (entregas.push(args), true),
    });
  const sinRelacion = JSON.stringify({ ...vistaActual, big_picture: { ...vistaActual.big_picture, aristas: [] } });

  it("rechaza la entrega que quita una relación y no entrega nada", async () => {
    entregas.length = 0;
    const r = await t().call("export_as_view", { viewName: "Contenedores", replace: true, notation: "c4", graph: sinRelacion });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("Web → API");
    expect(entregas).toHaveLength(0);
  });

  it("con allowRemovals la entrega pasa", async () => {
    entregas.length = 0;
    const r = await t().call("export_as_view", {
      viewName: "Contenedores",
      replace: true,
      notation: "c4",
      graph: sinRelacion,
      allowRemovals: true,
    });
    expect(r.isError).toBeFalsy();
    expect(entregas).toHaveLength(1);
  });

  // #824: las vistas de detalle del Constructor se crean sin sacarle la pestaña al humano.
  it("`background` llega a la app: la pestaña se crea sin activarse", async () => {
    entregas.length = 0;
    const r = await t().call("export_as_view", { viewName: "Detalle", notation: "c4", graph: JSON.stringify(vistaActual), background: true });
    expect(r.isError).toBeFalsy();
    expect((entregas[0] as unknown[])[4]).toBe(true);
    await t().call("export_as_view", { viewName: "Otra", notation: "c4", graph: JSON.stringify(vistaActual) });
    expect((entregas[1] as unknown[])[4]).toBeUndefined();
  });
});

describe("subprocesos por MCP (#638)", () => {
  const pedidos: any[] = [];
  const t = () =>
    toolsFor({
      readApp: async () => ({ ok: false, error: "no hace falta" }),
      actOnApp: async (req: any) => (pedidos.push(req), { ok: true, message: "hecho" }),
    });

  it("add_subview pide a la app crear y enlazar la vista de detalle", async () => {
    pedidos.length = 0;
    const out = await t().textOf("add_subview", { element: "Validar póliza", notation: "bpmn" });
    expect(out).toContain("hecho");
    expect(pedidos[0]).toMatchObject({ kind: "create-subview", element: "Validar póliza", notation: "bpmn" });
  });

  it("update_view_element con subview enlaza a una vista existente por nombre", async () => {
    pedidos.length = 0;
    await t().call("update_view_element", { name: "Validar póliza", subview: "Detalle" });
    expect(pedidos[0]).toMatchObject({ kind: "update-element", name: "Validar póliza", subview: "Detalle" });
  });
});

describe("suggest_views", () => {
  it("propone el paisaje C4 cuando el modelo nombra varios sistemas", async () => {
    const t = toolsFor();
    const created = await t.textOf("create_diagram", { name: "Ventas", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_node", { diagramId: id, id: "cmd", name: "Pagar", type: tipo("ddd", "command") });
    for (const [i, nombre] of ["Pasarela", "ERP", "Courier"].entries()) {
      await t.call("add_node", { diagramId: id, id: `s${i}`, name: nombre, type: tipo("ddd", "external") });
      await t.call("add_edge", { diagramId: id, from: "cmd", to: `s${i}`, label: "usa" });
    }
    expect(await t.textOf("suggest_views", { diagramId: id })).toContain("Paisaje de sistemas");
  });
});

describe("list_skills / install_skill", () => {
  it("lista los skills entregables con su ruta de instalación", async () => {
    const { textOf } = toolsFor();
    const out = await textOf("list_skills");
    expect(out).toContain("documento-a-processflow");
    expect(out).toContain("disenar-diagrama");
    expect(out).toContain(".claude/skills/");
  });

  it("instala en el proyecto del usuario con la configuración del transporte inyectada", async () => {
    const { textOf } = toolsFor({
      exportToApp: async () => true,
      exportViewToApp: async () => true,
      transport: "http",
      serverUrl: () => "http://127.0.0.1:7331/mcp",
    });
    const out = await textOf("install_skill", {
      skill: "disenar-diagrama",
      scope: "project",
      projectDir,
      overwrite: false,
      configure: true,
    });
    expect(out).toContain("Escritos");

    const md = await fs.readFile(
      path.join(projectDir, ".claude", "skills", "disenar-diagrama", "SKILL.md"),
      "utf8"
    );
    expect(md).toContain("## Configuración activa (generada al instalar)");
    expect(md).toContain("http://127.0.0.1:7331/mcp");
    // Las herramientas anunciadas son las REALMENTE registradas en este servidor.
    expect(md).toContain("get_app_state");
    expect(md).toContain("export_as_view");
    // El frontmatter sigue primero (si no, Claude Code no reconoce el skill).
    expect(md.startsWith("---\nname: disenar-diagrama\n")).toBe(true);
  });

  // Feature 030 (#791): cada arnés lee los skills de su propia carpeta.
  it("instala en la carpeta del arnés pedido y dice cómo se invoca ahí", async () => {
    const { textOf } = toolsFor();
    const out = await textOf("install_skill", { skill: "disenar-diagrama", scope: "project", projectDir, harness: "codex" });
    expect(out).toContain("Arnés: Codex");
    expect(out).toContain("$disenar-diagrama");
    const md = await fs.readFile(path.join(projectDir, ".agents", "skills", "disenar-diagrama", "SKILL.md"), "utf8");
    expect(md.startsWith("---\nname: disenar-diagrama\n")).toBe(true);
    await expect(fs.access(path.join(projectDir, ".claude", "skills", "disenar-diagrama"))).rejects.toThrow();

    await textOf("install_skill", { skill: "disenar-diagrama", scope: "project", projectDir, harness: "opencode" });
    await fs.access(path.join(projectDir, ".opencode", "skills", "disenar-diagrama", "SKILL.md"));
  });

  it("sin arnés lo deduce del cliente conectado; uno desconocido conserva la carpeta de Claude Code", async () => {
    const codex = toolsFor({ clientName: () => "codex-mcp-client" });
    expect(await codex.textOf("list_skills")).toContain(".agents/skills/disenar-diagrama/SKILL.md");
    expect(await codex.textOf("list_skills")).toContain("Cómo se invoca en Codex: $disenar-diagrama");
    await codex.textOf("install_skill", { skill: "disenar-diagrama", scope: "project", projectDir });
    await fs.access(path.join(projectDir, ".agents", "skills", "disenar-diagrama", "SKILL.md"));

    const otro = toolsFor({ clientName: () => "mi-cliente" });
    expect(await otro.textOf("list_skills")).toContain(".claude/skills/disenar-diagrama/SKILL.md");
  });

  it("con alcance de usuario va a la carpeta global de ese arnés", async () => {
    const home = path.join(projectDir, "home");
    const { textOf } = toolsFor({ homeDir: home });
    await textOf("install_skill", { skill: "disenar-diagrama", scope: "user", harness: "agy" });
    await fs.access(path.join(home, ".gemini", "config", "skills", "disenar-diagrama", "SKILL.md"));
    await textOf("install_skill", { skill: "disenar-diagrama", scope: "user", harness: "codex" });
    await fs.access(path.join(home, ".agents", "skills", "disenar-diagrama", "SKILL.md"));
  });

  it("en modo stdio el skill instalado declara lo que NO está disponible", async () => {
    const { textOf } = toolsFor();
    await textOf("install_skill", { skill: "disenar-diagrama", scope: "project", projectDir, overwrite: false, configure: true });
    const md = await fs.readFile(
      path.join(projectDir, ".claude", "skills", "disenar-diagrama", "SKILL.md"),
      "utf8"
    );
    expect(md).toContain("stdio");
    expect(md).toContain("No disponibles aquí");
    expect(md).toContain("export_as_view");
  });

  it("instala todos los skills con sus references y no pisa sin overwrite", async () => {
    const { textOf } = toolsFor();
    const primero = await textOf("install_skill", { skill: "all", scope: "project", projectDir, overwrite: false, configure: false });
    expect(primero).toContain(path.join("documento-a-processflow", "references", "ejemplos.md"));

    // Cambio intencional (issue #144 · D1): lo que ya está se COMPARA con lo que
    // se generaría, en vez de saltarse en silencio. Igual → "al día".
    const segundo = await textOf("install_skill", { skill: "all", scope: "project", projectDir, overwrite: false, configure: false });
    expect(segundo).toContain("Ya estaban al día");
    expect(segundo).not.toContain("DESACTUALIZADOS");

    const tercero = await textOf("install_skill", { skill: "all", scope: "project", projectDir, overwrite: true, configure: false });
    expect(tercero).toContain("Escritos");
  });

  it("exige projectDir con scope=project", async () => {
    const { call } = toolsFor();
    const res = await call("install_skill", { skill: "all", scope: "project", overwrite: false, configure: true });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("projectDir");
  });
});

// -----------------------------------------------------------------------------
// Lectura de la app: artefactos, vistas y otro proyecto (sólo modo app).
// -----------------------------------------------------------------------------

describe("lectura de la app (list_artifacts · get_artifact · list_views · get_view)", () => {
  const graph = (nombre: string, nodos: number) => ({
    nombre_proyecto: nombre,
    version: "1.0.0",
    fecha_analisis: "2026-08-19",
    notation: "ddd",
    big_picture: {
      descripcion: "",
      hotspots: [],
      nodos: Array.from({ length: nodos }, (_, i) => ({
        id: `n${i}`,
        nombre: `Nodo ${i}`,
        tipo_elemento: tipo("ddd", "command"),
        descripcion: "",
        estado_comparativo: "nuevo",
      })),
      aristas: [],
    },
    agregados: [],
  });

  /** Puente falso: contesta como lo haría el renderer. */
  const readApp = async (req: any) => {
    if (req.project && req.project !== "Otro") {
      return { ok: false, error: `No hay un proyecto que resuelva a "${req.project}".`, options: ["Seguros", "Otro"] };
    }
    const project = req.project === "Otro" ? "Otro" : "Seguros";
    if (req.kind === "artifacts") {
      return {
        ok: true,
        project,
        kind: "artifacts",
        artifacts: [
          { title: "Drivers de Arquitectura", kind: "drivers", render: "markdown", revision: 2, createdAt: "2026-08-19T00:00:00.000Z", chars: 120, revisions: [1, 2] },
        ],
      };
    }
    if (req.kind === "artifact") {
      if (req.title === "roadmap") {
        return { ok: false, error: "no resuelve", options: ["Drivers de Arquitectura (v2)"] };
      }
      return {
        ok: true,
        project,
        kind: "artifact",
        artifact: {
          title: "Drivers de Arquitectura",
          kind: "drivers",
          render: "markdown",
          revision: 2,
          createdAt: "2026-08-19T00:00:00.000Z",
          chars: 20,
          revisions: [1, 2],
          markdown: "## Contexto\ncuerpo del artefacto",
        },
      };
    }
    if (req.kind === "views") {
      return {
        ok: true,
        project,
        kind: "views",
        views: [{ name: "Modelo", kind: "design", notation: "ddd", builtin: true, elements: 3 }],
      };
    }
    if (req.name === "Secuencia") {
      return { ok: true, project, kind: "view", view: { name: "Secuencia", kind: "mermaid", elements: 0, mermaidCode: "sequenceDiagram\n  U->>S: hola" } };
    }
    return {
      ok: true,
      project,
      kind: "view",
      view: { name: "Modelo", kind: "design", notation: "ddd", builtin: true, elements: 2, graph: graph(project, 2) },
    };
  };

  it("sin readApp (modo stdio) las herramientas NO se registran", () => {
    const { tools } = toolsFor();
    for (const t of ["list_artifacts", "get_artifact", "list_views", "get_view", "get_focused_element"]) {
      expect(tools.has(t)).toBe(false);
    }
  });

  // Feature 019: la caja con la ficha abierta, entera, en una llamada.
  it("get_focused_element sirve la ficha que contesta la app y su error cuando no hay foco", async () => {
    const pedidos: any[] = [];
    const { textOf, call } = toolsFor({
      readApp: async (req: any) => {
        pedidos.push(req);
        if (pedidos.length > 1) return { ok: false, error: "No hay ninguna ficha abierta en la app.", options: ["Modelo"] };
        return {
          ok: true,
          project: "Seguros",
          kind: "focused",
          element: {
            view: "Modelo",
            id: "pagar",
            name: "Pagar pedido",
            type: "Comando",
            description: "Cobra",
            attachments: "",
            incoming: [],
            outgoing: [{ name: "Pedido pagado", label: "emite" }],
          },
        };
      },
    });
    const out = await textOf("get_focused_element");
    expect(pedidos[0]).toEqual({ kind: "focused" });
    expect(out).toContain("Pagar pedido");
    expect(out).toContain("Pedido pagado");
    expect(out).toContain("set_view_element_spec");

    const res = await call("get_focused_element");
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("ninguna ficha abierta");
    expect(res.content[0].text).toContain("Modelo");
  });

  it("lista los artefactos del proyecto activo con su revisión", async () => {
    const { textOf } = toolsFor({ readApp });
    const t = await textOf("list_artifacts");
    expect(t).toContain('Artefactos de "Seguros"');
    expect(t).toContain("Drivers de Arquitectura");
    expect(t).toContain("v2 (de 2)");
  });

  it("devuelve el Markdown del artefacto", async () => {
    const { textOf } = toolsFor({ readApp });
    const t = await textOf("get_artifact", { title: "drivers" });
    expect(t).toContain("# Drivers de Arquitectura (v2)");
    expect(t).toContain("cuerpo del artefacto");
  });

  it("un título que no resuelve devuelve isError con las opciones", async () => {
    const { call } = toolsFor({ readApp });
    const res = await call("get_artifact", { title: "roadmap" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("Disponibles: Drivers de Arquitectura (v2)");
  });

  it("un proyecto inexistente propone los que hay", async () => {
    const { call } = toolsFor({ readApp });
    const res = await call("list_artifacts", { project: "Aurora" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("Disponibles: Seguros · Otro");
  });

  it("lista vistas y llega a otro proyecto", async () => {
    const { textOf } = toolsFor({ readApp });
    expect(await textOf("list_views")).toContain('Vistas de "Seguros"');
    expect(await textOf("list_views", { project: "Otro" })).toContain('Vistas de "Otro"');
  });

  it("get_view devuelve Mermaid de la vista y NO crea diagrama sin importAs", async () => {
    const { textOf } = toolsFor({ readApp });
    const t = await textOf("get_view", { name: "Modelo" });
    expect(t).toContain('Vista "Modelo" de "Seguros"');
    expect(t).toContain("```mermaid");
    expect(t).not.toContain("diagramId");
  });

  it("una vista Mermaid devuelve su código tal cual", async () => {
    const { textOf } = toolsFor({ readApp });
    expect(await textOf("get_view", { name: "Secuencia" })).toContain("sequenceDiagram");
  });

  it("con importAs deja un diagrama EDITABLE en el workspace", async () => {
    const { textOf, call } = toolsFor({ readApp });
    const t = await textOf("get_view", { name: "Modelo", importAs: true });
    const id = /diagramId="([^"]+)"/.exec(t)?.[1];
    expect(id).toBeTruthy();
    // El diagrama existe de verdad: get_diagram lo encuentra y trae sus elementos.
    const resumen = (await call("get_diagram", { diagramId: id })).content[0].text as string;
    expect(resumen).toContain("Elementos: 2");
    // Y se llama como la VISTA, no como el proyecto que venía en su GraphData.
    expect(resumen).toContain("Modelo");
  });
});

describe("metadatos de la caja (referencias): contrato con el agente", () => {
  const TOOLS_CON_METADATA = ["add_node", "add_container", "update_element"];

  it("las tres herramientas declaran el parámetro `metadata`", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x" });
    for (const nombre of TOOLS_CON_METADATA) {
      expect(tools.get(nombre)!.def.inputSchema.metadata, nombre).toBeDefined();
    }
    // Borrar es explícito y sólo en update: agregar no debe obligar a reenviar todo.
    expect(tools.get("update_element")!.def.inputSchema.metadataRemove).toBeDefined();
    expect(tools.get("add_node")!.def.inputSchema.metadataRemove).toBeUndefined();
  });

  it("su documentación explica para qué sirve y da el ejemplo con repositorio y wiki", () => {
    // FR-008: la descripción de la tool es lo ÚNICO que el agente lee antes de
    // usarla. Si esto se afloja, la propiedad existe y nadie la usa.
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x" });
    for (const nombre of TOOLS_CON_METADATA) {
      // zod 4 ya no serializa las descripciones dentro del esquema: se leen
      // por la API pública (`description`), campo por campo y en profundidad.
      const def = tools.get(nombre)!.def;
      const doc = [def.description ?? "", ...descripcionesDe(def.inputSchema)].join("\n");
      expect(doc, nombre).toContain("repo");
      expect(doc, nombre).toContain("wiki");
      expect(doc, nombre).toMatch(/http\(s\)/);
      // Y la diferencia con la cita de la fuente, que ya se confundió una vez.
      expect(doc, nombre).toContain("source");
    }
  });
});

// =============================================================================
// Metadatos del proyecto y vista de datos desde el MCP (#133)
// =============================================================================

describe("registerProcessflowTools · metadatos del proyecto", () => {
  let ws: string;
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pfa-meta-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  /** Arranca el registro con workspace propio y crea un diagrama. */
  async function conDiagrama() {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    const creado = await tools.get("create_diagram")!.handler({ name: "Seguros", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(creado.content[0].text)![1];
    return { tools, id };
  }

  it("declara hotspots, responsables y notas, y el export los lleva al GraphData", async () => {
    const { tools, id } = await conDiagrama();
    const res = await tools.get("set_project_meta")!.handler({
      diagramId: id,
      hotspots: ["¿Quién cobra la prima?"],
      responsables: ["Ana"],
      notes: "Revisado con negocio.",
    });
    expect(res.isError).toBeUndefined();
    await tools.get("add_node")!.handler({ diagramId: id, name: "Cobrar", type: "Comando" });
    const out = path.join(ws, "salida.json");
    await tools.get("export_to_app")!.handler({ diagramId: id, outPath: out });
    const graph = JSON.parse(await fs.readFile(out, "utf8"));
    expect(graph.big_picture.hotspots).toEqual(["¿Quién cobra la prima?"]);
    expect(graph.responsables).toEqual(["Ana"]);
    expect(graph.notas).toContain("Revisado con negocio.");
  });

  it("una lista desmedida falla como error de la herramienta, no como excepción", async () => {
    const { tools, id } = await conDiagrama();
    const res = await tools.get("set_project_meta")!.handler({
      diagramId: id,
      hotspots: Array.from({ length: 40 }, (_, i) => `h${i}`),
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/máximo/i);
  });

  it("añade, reemplaza y quita read models; el nombre inexistente devuelve las opciones", async () => {
    const { tools, id } = await conDiagrama();
    await tools.get("add_read_model")!.handler({ diagramId: id, name: "Panel", description: "v1", projects: ["Prima cobrada"] });
    const rep = await tools.get("add_read_model")!.handler({ diagramId: id, name: "Panel", description: "v2" });
    expect(rep.content[0].text).toContain("Reemplazado");
    await tools.get("add_read_model")!.handler({ diagramId: id, name: "Reportes" });

    // get_diagram declara lo que ya existe: sin esto el agente lo pisa.
    const visto = await tools.get("get_diagram")!.handler({ diagramId: id });
    expect(visto.content[0].text).toContain("Read models: 2");
    expect(visto.content[0].text).toContain("Panel");

    const quitado = await tools.get("remove_read_model")!.handler({ diagramId: id, name: "Panel" });
    expect(quitado.isError).toBeUndefined();
    const falla = await tools.get("remove_read_model")!.handler({ diagramId: id, name: "Panel" });
    expect(falla.isError).toBe(true);
    expect(falla.content[0].text).toContain("Reportes");
  });

  it("reimportar un GraphData con los campos llenos NO los borra al exportar de nuevo", async () => {
    const { tools, id } = await conDiagrama();
    await tools.get("add_node")!.handler({ diagramId: id, name: "Cobrar", type: "Comando" });
    await tools.get("set_project_meta")!.handler({ diagramId: id, hotspots: ["Cobro"], responsables: ["Ana"], notes: "Nota del humano." });
    await tools.get("add_read_model")!.handler({ diagramId: id, name: "Panel" });
    const ida = path.join(ws, "ida.json");
    await tools.get("export_to_app")!.handler({ diagramId: id, outPath: ida });

    const reimportado = await tools.get("import_diagram")!.handler({ path: ida });
    const id2 = /diagramId="([^"]+)"/.exec(reimportado.content[0].text)![1];
    const vuelta = path.join(ws, "vuelta.json");
    await tools.get("export_to_app")!.handler({ diagramId: id2, outPath: vuelta });
    const graph = JSON.parse(await fs.readFile(vuelta, "utf8"));
    expect(graph.big_picture.hotspots).toEqual(["Cobro"]);
    expect(graph.responsables).toEqual(["Ana"]);
    expect(graph.notas).toContain("Nota del humano.");
    expect(graph.read_models.map((r: any) => r.nombre)).toEqual(["Panel"]);
  });
});

// -----------------------------------------------------------------------------
// Spec 025 — catálogo de iconos: list_icons, `icon` en add_node/update_element.
// -----------------------------------------------------------------------------

describe("iconos de tecnología (spec 025)", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-icon-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  it("list_icons busca por nombre y alias, lista categorías sin query y dice cuando no hay nada", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    const kafka = await tools.get("list_icons")!.handler({ query: "kafka", limit: 30 });
    expect(kafka.content[0].text).toContain("`si-apachekafka`");
    const cats = await tools.get("list_icons")!.handler({ limit: 30 });
    expect(cats.content[0].text).toContain("bases-de-datos");
    const nada = await tools.get("list_icons")!.handler({ query: "zzz-no", limit: 30 });
    expect(nada.content[0].text).toMatch(/Ningún icono/);
  });

  it("add_node y update_element llevan el icono; un id desconocido queda avisado", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    const creado = await tools.get("create_diagram")!.handler({ name: "Paisaje", notation: "c4" });
    const id = /diagramId="([^"]+)"/.exec(creado.content[0].text)![1];
    // Con espacios alrededor: se guarda recortado y NO se avisa (es válido).
    const alta = await tools.get("add_node")!.handler({ diagramId: id, name: "Cuentas", type: "Base de Datos", id: "db", icon: " si-postgresql " });
    expect(alta.content[0].text).not.toMatch(/no está en el catálogo/);
    await tools.get("add_node")!.handler({ diagramId: id, name: "App", type: "Sistema", id: "app" });
    await tools.get("add_edge")!.handler({ diagramId: id, source: "app", target: "db", label: "lee [SQL]" });
    const upd = await tools.get("update_element")!.handler({ diagramId: id, id: "app", icon: "si-no-existe" });
    expect(upd.content[0].text).toMatch(/no está en el catálogo/);
    const out = path.join(ws, "p.json");
    await tools.get("export_to_app")!.handler({ diagramId: id, outPath: out });
    const graph = JSON.parse(await fs.readFile(out, "utf8"));
    const nodos = graph.big_picture.nodos;
    expect(nodos.find((n: any) => n.id === "db").icono).toBe("si-postgresql");
    expect(nodos.find((n: any) => n.id === "app").icono).toBe("si-no-existe");
    const val = await tools.get("validate_diagram")!.handler({ diagramId: id });
    expect(val.content[0].text).toMatch(/\[ICONO\]/);
    // Cadena vacía quita el icono.
    await tools.get("update_element")!.handler({ diagramId: id, id: "app", icon: "" });
    const val2 = await tools.get("validate_diagram")!.handler({ diagramId: id });
    expect(val2.content[0].text).not.toMatch(/\[ICONO\]/);
  });
});

// -----------------------------------------------------------------------------
// Issue #540 — import_mermaid: redibujar, no convertir, con ledger de fidelidad.
// -----------------------------------------------------------------------------

describe("import_mermaid", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-mmd-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  it("importa una secuencia de un .mmd, la deja fijada y responde con el ledger", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    await fs.writeFile(
      path.join(ws, "oauth.mmd"),
      ["sequenceDiagram", "  participant C as Cliente", "  C->>A: pedir token", "  Note over C: nota", "  A-->>C: token"].join("\n")
    );
    const res = await tools.get("import_mermaid")!.handler({ path: "oauth.mmd" });
    expect(res.isError).toBeUndefined();
    const txt = res.content[0].text as string;
    expect(txt).toContain('diagramId="oauth"');
    expect(txt).toContain("notación uml");
    expect(txt).toContain("2 relación(es) → 2 dibujada(s)");
    expect(txt).toMatch(/nota/);
    // Quedó fijado: get_diagram sin id lo encuentra.
    const g = await tools.get("get_diagram")!.handler({});
    expect(g.content[0].text).toContain("Cliente");
  });

  it("de un Markdown elige el bloque pedido y rechaza las gramáticas que no soporta", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    await fs.writeFile(
      path.join(ws, "README.md"),
      ["# Doc", "```mermaid", "pie", '  "a": 1', "```", "```mermaid", "flowchart LR", '  a["Web<br><i>Contenedor</i>"] --> b["API<br><i>Componente</i>"]', "```"].join("\n")
    );
    const malo = await tools.get("import_mermaid")!.handler({ path: "README.md" });
    expect(malo.isError).toBe(true);
    expect(malo.content[0].text).toMatch(/pie/);
    expect(malo.content[0].text).toContain("[1] flowchart");
    const bueno = await tools.get("import_mermaid")!.handler({ path: "README.md", block: 1, notation: "c4" });
    expect(bueno.isError).toBeUndefined();
    expect(bueno.content[0].text).toContain("bloque 1 de 2");
    expect(bueno.content[0].text).toContain("notación c4");
  });

  it("un archivo que no existe o sin Mermaid es un error, nunca un import vacío", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    expect((await tools.get("import_mermaid")!.handler({ path: "no.mmd" })).isError).toBe(true);
    await fs.writeFile(path.join(ws, "texto.md"), "# sin diagramas");
    const r = await tools.get("import_mermaid")!.handler({ path: "texto.md" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/ningún bloque/);
  });
});

// -----------------------------------------------------------------------------
// Issue #144 — la puerta del estado comparativo, el vocabulario del workspace,
// el nombre del proyecto al exportar y la higiene de la instalación del skill.
// -----------------------------------------------------------------------------

describe("estado_comparativo · A", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-estado-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  async function conDiagrama() {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    const creado = await tools.get("create_diagram")!.handler({ name: "Seguros", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(creado.content[0].text)![1];
    return { tools, id };
  }

  it("las tres herramientas declaran el parámetro `estado` con el mismo vocabulario", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    for (const t of ["add_node", "add_container", "update_element"]) {
      const shape = tools.get(t)!.def.inputSchema;
      expect(shape.estado, `${t} sin \`estado\``).toBeDefined();
      // zod 4: el enum expone `options`; `unwrap()` quita el `optional`.
      const opciones = (shape.estado.unwrap?.() ?? shape.estado).options;
      expect(opciones).toContain("existente");
      expect(opciones).toContain("modificado");
      expect(opciones).toContain("nuevo");
    }
  });

  it("el estado sobrevive add_node/add_container → export → import → export", async () => {
    const { tools, id } = await conDiagrama();
    await tools.get("add_container")!.handler({
      diagramId: id, name: "Pólizas", type: "Agregado", estado: "existente",
    });
    await tools.get("add_node")!.handler({
      diagramId: id, name: "Cobrar", type: "Comando", container: "Pólizas", estado: "modificado",
    });
    await tools.get("add_node")!.handler({ diagramId: id, name: "Anular", type: "Comando", container: "Pólizas" });

    const ida = path.join(ws, "ida.json");
    await tools.get("export_to_app")!.handler({ diagramId: id, outPath: ida });
    const uno = JSON.parse(await fs.readFile(ida, "utf8"));
    expect(uno.agregados[0].estado_comparativo).toBe("existente");
    expect(uno.agregados[0].nodos.find((n: any) => n.nombre === "Cobrar").estado_comparativo).toBe("modificado");
    // Sin declararlo sigue siendo "nuevo": el default no cambia.
    expect(uno.agregados[0].nodos.find((n: any) => n.nombre === "Anular").estado_comparativo).toBe("nuevo");

    const reimportado = await tools.get("import_diagram")!.handler({ path: ida });
    const id2 = /diagramId="([^"]+)"/.exec(reimportado.content[0].text)![1];
    const vuelta = path.join(ws, "vuelta.json");
    await tools.get("export_to_app")!.handler({ diagramId: id2, outPath: vuelta });
    const dos = JSON.parse(await fs.readFile(vuelta, "utf8"));
    expect(dos.agregados[0].estado_comparativo).toBe("existente");
    expect(dos.agregados[0].nodos.find((n: any) => n.nombre === "Cobrar").estado_comparativo).toBe("modificado");
  });

  it("update_element cambia el estado de un elemento ya creado", async () => {
    const { tools, id } = await conDiagrama();
    await tools.get("add_node")!.handler({ diagramId: id, name: "Cobrar", type: "Comando", id: "cobrar" });
    const res = await tools.get("update_element")!.handler({ diagramId: id, id: "cobrar", estado: "existente" });
    expect(res.isError).toBeUndefined();
    const out = path.join(ws, "s.json");
    await tools.get("export_to_app")!.handler({ diagramId: id, outPath: out });
    const graph = JSON.parse(await fs.readFile(out, "utf8"));
    expect(graph.big_picture.nodos[0].estado_comparativo).toBe("existente");
  });
});

describe("fricción de ingesta y exportación · C", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-fric-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  function toolsDe() {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    return tools;
  }
  async function crear(tools: Map<string, any>, name: string) {
    const creado = await tools.get("create_diagram")!.handler({ name, notation: "c4" });
    return /diagramId="([^"]+)"/.exec(creado.content[0].text)![1];
  }

  it("C1 · export_to_app acepta projectName y el GraphData sale con ese nombre", async () => {
    const tools = toolsDe();
    const id = await crear(tools, "Geiser · C4 L1 Contexto");
    await tools.get("add_node")!.handler({ diagramId: id, name: "Portal", type: "Sistema Externo" });
    const out = path.join(ws, "c4.json");
    const res = await tools.get("export_to_app")!.handler({ diagramId: id, projectName: "Geiser", outPath: out });
    expect(res.isError).toBeUndefined();
    const graph = JSON.parse(await fs.readFile(out, "utf8"));
    expect(graph.nombre_proyecto).toBe("Geiser");
  });

  it("C1 · sin projectName manda el nombre del diagrama (no cambia el default)", async () => {
    const tools = toolsDe();
    const id = await crear(tools, "Geiser · C4 L1 Contexto");
    const out = path.join(ws, "c4b.json");
    await tools.get("export_to_app")!.handler({ diagramId: id, outPath: out });
    const graph = JSON.parse(await fs.readFile(out, "utf8"));
    expect(graph.nombre_proyecto).toBe("Geiser · C4 L1 Contexto");
  });

  it("C3 · list_diagrams devuelve el VOCABULARIO, no sólo los ids", async () => {
    const tools = toolsDe();
    const id = await crear(tools, "Paisaje");
    await tools.get("add_node")!.handler({ diagramId: id, name: "OFAC Screening", type: "Sistema Externo" });
    const salida = (await tools.get("list_diagrams")!.handler({ names: true, limit: 40 })).content[0].text;
    expect(salida).toContain("OFAC Screening");
    expect(salida).toContain("Paisaje");
    expect(salida).toMatch(/reus/i);

    const corto = (await tools.get("list_diagrams")!.handler({ names: false, limit: 40 })).content[0].text;
    expect(corto).not.toContain("OFAC Screening");
  });

  it("C3 · el tope de nombres resume el resto en vez de volcarlo entero", async () => {
    const tools = toolsDe();
    const id = await crear(tools, "Grande");
    for (let i = 0; i < 5; i++) {
      await tools.get("add_node")!.handler({ diagramId: id, name: `Sistema ${i}`, type: "Sistema Externo" });
    }
    const salida = (await tools.get("list_diagrams")!.handler({ names: true, limit: 2 })).content[0].text;
    expect(salida).toContain("y 3 más");
  });
});

describe("higiene del skill y de los metadatos · D", () => {
  let ws = "";
  let proj = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-d-"));
    proj = await fs.mkdtemp(path.join(os.tmpdir(), "pf-dproj-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
    await fs.rm(proj, { recursive: true, force: true });
  });

  it("D1 · avisa que el skill en disco DIFIERE del que generaría, en vez de saltarlo callado", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    const args = { skill: "disenar-diagrama", scope: "project", projectDir: proj, overwrite: false, configure: false };
    await tools.get("install_skill")!.handler(args);

    const skillMd = path.join(proj, ".claude", "skills", "disenar-diagrama", "SKILL.md");
    await fs.writeFile(skillMd, "# skill viejo, de otra versión\n", "utf8");

    const segundo = (await tools.get("install_skill")!.handler(args)).content[0].text;
    expect(segundo).toContain("DESACTUALIZADOS");
    expect(segundo).toContain("overwrite=true");

    const tercero = (await tools.get("install_skill")!.handler({ ...args, overwrite: true })).content[0].text;
    expect(tercero).toContain("Escritos");
    expect(await fs.readFile(skillMd, "utf8")).not.toContain("skill viejo");
  });

  it("D2 · metadata acepta el array serializado como texto (tropiezo de clientes MCP)", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    const esquema = tools.get("add_node")!.def.inputSchema.metadata;

    const comoTexto = esquema.parse('[{"clave":"repo","valor":"acme/pagos-svc"}]');
    expect(comoTexto).toEqual([{ clave: "repo", valor: "acme/pagos-svc" }]);
    // El array de siempre sigue funcionando.
    expect(esquema.parse([{ clave: "wiki", valor: "Pagos" }])).toEqual([{ clave: "wiki", valor: "Pagos" }]);

    // Un texto que no es JSON falla diciendo CÓMO se manda.
    const malo = esquema.safeParse("repo=acme/pagos-svc");
    expect(malo.success).toBe(false);
    expect(JSON.stringify(malo.error.issues)).toContain("LISTA de objetos");
  });
});

// -----------------------------------------------------------------------------
// Fijar el diagrama de trabajo: `diagramId` deja de repetirse en cada llamada.
// -----------------------------------------------------------------------------

describe("use_diagram · diagrama de trabajo fijado", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-fijar-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  function toolsDe(opts: Record<string, unknown> = {}) {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws, ...opts } as any);
    return tools;
  }
  const idDe = (res: any) => /diagramId="([^"]+)"/.exec(res.content[0].text)![1];

  it("create_diagram fija el recién creado y las llamadas siguientes omiten el id", async () => {
    const tools = toolsDe();
    const creado = await tools.get("create_diagram")!.handler({ name: "Seguros", notation: "ddd" });
    expect(creado.content[0].text).toContain("FIJADO");
    const res = await tools.get("add_node")!.handler({ name: "Cobrar", type: "Comando" });
    expect(res.isError).toBeUndefined();
    const visto = await tools.get("get_diagram")!.handler({});
    expect(visto.content[0].text).toContain("Cobrar");
    expect(idDe(creado)).toBe("seguros");
  });

  it("el fijado sobrevive a otro servidor (vive en el workspace, no en memoria)", async () => {
    await toolsDe().get("create_diagram")!.handler({ name: "Seguros", notation: "ddd" });
    // Otro registro = otra petición del transporte HTTP, que es stateless.
    const otro = toolsDe();
    await otro.get("add_node")!.handler({ name: "Anular", type: "Comando" });
    expect((await otro.get("get_diagram")!.handler({})).content[0].text).toContain("Anular");
  });

  it("el `diagramId` explícito gana sobre el fijado", async () => {
    const tools = toolsDe();
    await tools.get("create_diagram")!.handler({ name: "Uno", notation: "ddd" });
    const dos = idDe(await tools.get("create_diagram")!.handler({ name: "Dos", notation: "ddd" }));
    // "Dos" quedó fijado; la llamada apunta a "uno" a propósito.
    await tools.get("add_node")!.handler({ diagramId: "uno", name: "SoloEnUno", type: "Comando" });
    expect((await tools.get("get_diagram")!.handler({ diagramId: "uno" })).content[0].text).toContain("SoloEnUno");
    expect((await tools.get("get_diagram")!.handler({})).content[0].text).not.toContain("SoloEnUno");
    expect(dos).toBe("dos");
  });

  it("use_diagram cambia el fijado, lo informa y lo suelta", async () => {
    const tools = toolsDe();
    await tools.get("create_diagram")!.handler({ name: "Uno", notation: "ddd" });
    await tools.get("create_diagram")!.handler({ name: "Dos", notation: "ddd" });

    expect((await tools.get("use_diagram")!.handler({})).content[0].text).toContain('"dos"');
    await tools.get("use_diagram")!.handler({ diagramId: "uno" });
    await tools.get("add_node")!.handler({ name: "EnUno", type: "Comando" });
    expect((await tools.get("get_diagram")!.handler({ diagramId: "uno" })).content[0].text).toContain("EnUno");

    await tools.get("use_diagram")!.handler({ clear: true });
    const sinFijar = await tools.get("add_node")!.handler({ name: "X", type: "Comando" });
    expect(sinFijar.isError).toBe(true);
    expect(sinFijar.content[0].text).toContain("use_diagram");
  });

  it("un id inexistente en use_diagram devuelve las opciones", async () => {
    const tools = toolsDe();
    await tools.get("create_diagram")!.handler({ name: "Uno", notation: "ddd" });
    const res = await tools.get("use_diagram")!.handler({ diagramId: "fantasma" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain('"uno"');
  });

  it("la configuración del servidor sirve de default cuando no hay fijado", async () => {
    const tools = toolsDe({ defaultDiagramId: "uno" });
    await tools.get("create_diagram")!.handler({ name: "Uno", notation: "ddd" });
    await tools.get("create_diagram")!.handler({ name: "Dos", notation: "ddd" });
    await tools.get("use_diagram")!.handler({ clear: true });
    await tools.get("add_node")!.handler({ name: "PorConfig", type: "Comando" });
    expect((await tools.get("get_diagram")!.handler({ diagramId: "uno" })).content[0].text).toContain("PorConfig");
  });
});

// -----------------------------------------------------------------------------
// Entregar al PROYECTO de la app: actualizar el que ya existe en vez de dejar
// una copia nueva por cada diseño.
// -----------------------------------------------------------------------------

describe("export_to_app · actualizar el proyecto de la app", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-proy-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  const estado = (activo: string | null, otros: string[] = []) => ({
    projectName: activo,
    counts: { containers: 0, nodes: 0, edges: 0 },
    views: [],
    viewsLimit: 50,
    projects: otros,
    updatedAt: "2026-08-25T00:00:00.000Z",
  });

  async function conApp(opts: Record<string, unknown>) {
    const entregas: { name: string; target?: { project: string } }[] = [];
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: ws,
      exportToApp: async (name: string, _g: any, target?: { project: string }) => {
        entregas.push({ name, target });
        return true;
      },
      ...opts,
    } as any);
    await tools.get("create_diagram")!.handler({ name: "Enrollment v2", notation: "c4" });
    await tools.get("add_node")!.handler({ name: "Portal", type: "Sistema Externo" });
    return { tools, entregas };
  }

  it("por defecto ACTUALIZA el proyecto abierto en la app", async () => {
    const { tools, entregas } = await conApp({ getAppState: () => estado("Enrollment v2") });
    const res = await tools.get("export_to_app")!.handler({});
    expect(res.isError).toBeUndefined();
    expect(entregas[0].target).toEqual({ project: "Enrollment v2" });
    expect(res.content[0].text).toContain("ACTUALIZADO");
  });

  it("`project` manda al proyecto nombrado, aunque no sea el abierto", async () => {
    const { tools, entregas } = await conApp({
      getAppState: () => estado("Otro", ["Otro", "Enrollment v2"]),
    });
    await tools.get("export_to_app")!.handler({ project: "Enrollment v2" });
    expect(entregas[0].target).toEqual({ project: "Enrollment v2" });
  });

  it("la configuración del servidor fija el proyecto destino sin repetirlo", async () => {
    const { tools, entregas } = await conApp({
      defaultProject: "Enrollment v2",
      getAppState: () => estado("Otro", ["Otro", "Enrollment v2"]),
    });
    await tools.get("export_to_app")!.handler({});
    expect(entregas[0].target).toEqual({ project: "Enrollment v2" });
  });

  it('mode="new" sigue creando un proyecto aparte', async () => {
    const { tools, entregas } = await conApp({ getAppState: () => estado("Enrollment v2") });
    const res = await tools.get("export_to_app")!.handler({ mode: "new" });
    expect(entregas[0].target).toBeUndefined();
    expect(res.content[0].text).toContain("NUEVO");
  });

  it("un proyecto que no existe NO se crea a escondidas: avisa y deja el .json", async () => {
    const { tools, entregas } = await conApp({ getAppState: () => estado("Otro", ["Otro"]) });
    const res = await tools.get("export_to_app")!.handler({ project: "Fantasma" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain('"Otro"');
    expect(res.content[0].text).toContain("El .json quedó en:");
    expect(entregas).toHaveLength(0);
  });

  it("sin proyecto abierto y sin pedir uno, crea el primero (pantalla de bienvenida)", async () => {
    const { tools, entregas } = await conApp({ getAppState: () => estado(null, []) });
    const res = await tools.get("export_to_app")!.handler({});
    expect(res.isError).toBeUndefined();
    expect(entregas[0].target).toBeUndefined();
    expect(res.content[0].text).toContain("NUEVO");
  });

  it("pero si PIDIÓ un proyecto por nombre y no existe, no inventa uno", async () => {
    const { tools, entregas } = await conApp({ getAppState: () => estado(null, []) });
    const res = await tools.get("export_to_app")!.handler({ project: "Enrollment v2" });
    expect(res.isError).toBe(true);
    expect(entregas).toHaveLength(0);
  });

  it("en modo stdio (sin app) el .json se escribe igual y nadie habla de proyectos", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws } as any);
    await tools.get("create_diagram")!.handler({ name: "Solo", notation: "ddd" });
    const out = path.join(ws, "solo.json");
    const res = await tools.get("export_to_app")!.handler({ outPath: out });
    expect(res.isError).toBeUndefined();
    expect(JSON.parse(await fs.readFile(out, "utf8")).nombre_proyecto).toBe("Solo");
  });
});

// -----------------------------------------------------------------------------
// #147 — reemplazar una VISTA en vez de dejar dos pestañas con el mismo nombre.
// -----------------------------------------------------------------------------

describe("export_as_view · replace", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-vista-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  const estadoConVistas = (nombres: { name: string; builtin?: boolean }[]) => ({
    projectName: "Seguros",
    counts: { containers: 0, nodes: 0, edges: 0 },
    views: nombres.map((v, i) => ({ id: `v${i}`, name: v.name, kind: "design", builtin: v.builtin, elements: 3 })),
    viewsLimit: 50,
    projects: ["Seguros"],
    updatedAt: "2026-08-25T00:00:00.000Z",
  });

  async function conVistas(vistas: { name: string; builtin?: boolean }[]) {
    const entregas: { name: string; replace?: boolean }[] = [];
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: ws,
      getAppState: () => estadoConVistas(vistas),
      exportViewToApp: async (name: string, _g: any, _n: any, replace?: boolean) => {
        entregas.push({ name, replace });
        return true;
      },
    } as any);
    await tools.get("create_diagram")!.handler({ name: "Proceso de alta", notation: "bpmn" });
    await tools.get("add_node")!.handler({ name: "Recibir", type: "Tarea" });
    return { tools, entregas };
  }

  it("actualiza la pestaña que ya existe y lo dice", async () => {
    const { tools, entregas } = await conVistas([
      { name: "Modelo", builtin: true },
      { name: "Proceso de alta" },
    ]);
    const res = await tools.get("export_as_view")!.handler({ replace: true });
    expect(res.isError).toBeUndefined();
    expect(entregas[0]).toEqual({ name: "Proceso de alta", replace: true });
    expect(res.content[0].text).toContain("ACTUALIZADA");
  });

  it("sin replace sigue agregando una pestaña", async () => {
    const { tools, entregas } = await conVistas([{ name: "Proceso de alta" }]);
    const res = await tools.get("export_as_view")!.handler({});
    expect(entregas[0].replace).toBeUndefined();
    expect(res.content[0].text).toContain("enviada");
  });

  it("con replace y una vista que no existe, avisa con las opciones y NO entrega", async () => {
    const { tools, entregas } = await conVistas([{ name: "Otra cosa" }]);
    const res = await tools.get("export_as_view")!.handler({ viewName: "Fantasma", replace: true });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain('"Otra cosa"');
    expect(entregas).toHaveLength(0);
  });

  it("una vista del sistema no se reemplaza", async () => {
    const { tools, entregas } = await conVistas([{ name: "Modelo", builtin: true }]);
    const res = await tools.get("export_as_view")!.handler({ viewName: "Modelo", replace: true });
    expect(res.isError).toBe(true);
    expect(entregas).toHaveLength(0);
  });
});

// -----------------------------------------------------------------------------
// #431 — un grafo ya armado (modo creativo) entra como pestaña sin pasar por el workspace.
// -----------------------------------------------------------------------------

describe("export_as_view · graph directo (#431)", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-vista-graph-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  const grafo = (nodos: { id: string; nombre: string; tipo_elemento: string }[]) =>
    JSON.stringify({
      nombre_proyecto: "Hexagonal",
      version: "1.0.0",
      notation: "c4",
      fecha_analisis: "2026-10-02",
      big_picture: { descripcion: "", hotspots: [], nodos, aristas: [] },
      agregados: [],
      read_models: [],
      politicas_inter_agregados: [],
      responsables: [],
      notas: "",
      transcript: "",
    });

  function servidor() {
    const entregas: { name: string; notation: string; replace?: boolean }[] = [];
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: ws,
      getAppState: () => null,
      exportViewToApp: async (name: string, _g: any, notation: string, replace?: boolean) => {
        entregas.push({ name, notation, replace });
        return true;
      },
    } as any);
    return { tools, entregas };
  }

  it("crea la pestaña con el grafo, sin diagrama en el workspace", async () => {
    const { tools, entregas } = servidor();
    const res = await tools.get("export_as_view")!.handler({
      viewName: "Arquitectura hexagonal",
      notation: "c4",
      graph: grafo([{ id: "api", nombre: "API", tipo_elemento: "Contenedor" }]),
    });
    expect(res.isError).toBeUndefined();
    expect(entregas).toEqual([{ name: "Arquitectura hexagonal", notation: "c4", replace: undefined }]);
    expect(res.content[0].text).toContain("creada");
    expect(res.content[0].text).toContain("1 elemento");
  });

  it("sin notación, sin nombre, JSON roto o sin elementos: no entrega nada", async () => {
    const { tools, entregas } = servidor();
    const lleno = grafo([{ id: "api", nombre: "API", tipo_elemento: "Contenedor" }]);
    for (const args of [
      { viewName: "X", graph: lleno },
      { notation: "c4", graph: lleno },
      { viewName: "X", notation: "c4", graph: "{roto" },
      { viewName: "X", notation: "c4", graph: grafo([]) },
    ]) {
      const res = await tools.get("export_as_view")!.handler(args);
      expect(res.isError).toBe(true);
    }
    expect(entregas).toHaveLength(0);
  });
});

// -----------------------------------------------------------------------------
// #149 — la herramienta contesta la verdad: ids llamables y borrados que ocurren.
// -----------------------------------------------------------------------------

describe("ids y borrados por herramienta (#149)", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-ids-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  const UUID = "a1b2c3d4-e5f6-4711-8899-aabbccddeeff";

  async function conUuid() {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws } as any);
    await tools.get("create_diagram")!.handler({ name: "Seguros", notation: "ddd" });
    await tools.get("add_node")!.handler({ id: UUID, name: "Cobrar", type: "Comando" });
    return tools;
  }

  it("get_diagram declara qué id hay que usar cuando el dibujo lo cambia", async () => {
    const tools = await conUuid();
    const out = (await tools.get("get_diagram")!.handler({})).content[0].text;
    expect(out).toContain(UUID);
    expect(out).toMatch(/id REAL/i);
  });

  it("remove_element con un id inexistente NO dice que lo borró", async () => {
    const tools = await conUuid();
    const res = await tools.get("remove_element")!.handler({ id: "fantasma" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(UUID);
    // El elemento sigue ahí.
    expect((await tools.get("get_diagram")!.handler({})).content[0].text).toContain("Cobrar");
  });

  it("el id copiado del dibujo sirve para borrar de verdad", async () => {
    const tools = await conUuid();
    const dibujado = UUID.replace(/-/g, "_");
    const res = await tools.get("remove_element")!.handler({ id: dibujado });
    expect(res.isError).toBeUndefined();
    expect((await tools.get("get_diagram")!.handler({})).content[0].text).not.toContain("Cobrar");
  });
});

// -----------------------------------------------------------------------------
// #150 — el agente recoge lo que ensucia: borrar y renombrar pestañas.
// -----------------------------------------------------------------------------

describe("delete_view · rename_view", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-vw-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  it("sin actOnApp (modo stdio) las herramientas NO se registran", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws } as any);
    expect(tools.has("delete_view")).toBe(false);
    expect(tools.has("rename_view")).toBe(false);
  });

  it("borra por nombre y devuelve lo que contestó la app", async () => {
    const pedidos: any[] = [];
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: ws,
      actOnApp: async (req: any) => {
        pedidos.push(req);
        return { ok: true, message: 'Vista "Sandbox" eliminada del proyecto activo. Vistas propias: 2 de 50.' };
      },
    } as any);

    const res = await tools.get("delete_view")!.handler({ name: "Sandbox" });
    expect(pedidos[0]).toEqual({ kind: "delete-view", name: "Sandbox" });
    expect(res.isError).toBeUndefined();
    expect(res.content[0].text).toContain("eliminada");
    expect(res.content[0].text).toContain("2 de 50");
  });

  it("lo que la app rechaza vuelve como error de la herramienta, no como éxito", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: ws,
      actOnApp: async () => ({ ok: false, error: 'No hay una vista llamada "Fantasma"…' }),
    } as any);
    const res = await tools.get("delete_view")!.handler({ name: "Fantasma" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("Fantasma");
  });

  it("renombrar pasa el nombre nuevo", async () => {
    const pedidos: any[] = [];
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: ws,
      actOnApp: async (req: any) => {
        pedidos.push(req);
        return { ok: true, message: "ok" };
      },
    } as any);
    await tools.get("rename_view")!.handler({ name: "Sandbox", newName: "Sandbox v2" });
    expect(pedidos[0]).toEqual({ kind: "rename-view", name: "Sandbox", newName: "Sandbox v2" });
  });
});

// -----------------------------------------------------------------------------
// #148 — fijar el proyecto destino sin línea de comandos (transporte HTTP).
// -----------------------------------------------------------------------------

describe("use_project", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-up-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  const estado = (activo: string | null, otros: string[] = []) => ({
    projectName: activo,
    counts: { containers: 0, nodes: 0, edges: 0 },
    views: [],
    viewsLimit: 50,
    projects: otros,
    updatedAt: "2026-08-25T00:00:00.000Z",
  });

  async function conApp(opts: Record<string, unknown> = {}) {
    const entregas: { target?: { project: string } }[] = [];
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: ws,
      getAppState: () => estado("Abierto", ["Abierto", "Enrollment v2"]),
      exportToApp: async (_n: string, _g: any, target?: { project: string }) => {
        entregas.push({ target });
        return true;
      },
      ...opts,
    } as any);
    await tools.get("create_diagram")!.handler({ name: "Diseño", notation: "c4" });
    await tools.get("add_node")!.handler({ name: "Portal", type: "Sistema Externo" });
    return { tools, entregas };
  }

  it("sin app (stdio) no se registra: no hay proyectos que fijar", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws } as any);
    expect(tools.has("use_project")).toBe(false);
  });

  it("fija el destino y export_to_app lo usa sin repetirlo", async () => {
    const { tools, entregas } = await conApp();
    const fijado = await tools.get("use_project")!.handler({ project: "Enrollment v2" });
    expect(fijado.isError).toBeUndefined();
    await tools.get("export_to_app")!.handler({});
    expect(entregas[0].target).toEqual({ project: "Enrollment v2" });
  });

  it("el `project` de la llamada gana sobre el fijado", async () => {
    const { tools, entregas } = await conApp();
    await tools.get("use_project")!.handler({ project: "Enrollment v2" });
    await tools.get("export_to_app")!.handler({ project: "Abierto" });
    expect(entregas[0].target).toEqual({ project: "Abierto" });
  });

  it("el fijado gana sobre la configuración del servidor", async () => {
    const { tools, entregas } = await conApp({ defaultProject: "Abierto" });
    await tools.get("use_project")!.handler({ project: "Enrollment v2" });
    await tools.get("export_to_app")!.handler({});
    expect(entregas[0].target).toEqual({ project: "Enrollment v2" });
  });

  it("clear vuelve al proyecto abierto", async () => {
    const { tools, entregas } = await conApp();
    await tools.get("use_project")!.handler({ project: "Enrollment v2" });
    await tools.get("use_project")!.handler({ clear: true });
    await tools.get("export_to_app")!.handler({});
    expect(entregas[0].target).toEqual({ project: "Abierto" });
  });

  it("informa el estado y rechaza un proyecto que la app no tiene", async () => {
    const { tools } = await conApp();
    const info = await tools.get("use_project")!.handler({});
    expect(info.content[0].text).toContain("Abierto");
    const malo = await tools.get("use_project")!.handler({ project: "Fantasma" });
    expect(malo.isError).toBe(true);
    expect(malo.content[0].text).toContain("Enrollment v2");
  });

  it("fijar el proyecto no borra el diagrama fijado (comparten archivo)", async () => {
    const { tools } = await conApp();
    await tools.get("use_project")!.handler({ project: "Enrollment v2" });
    // El diagrama quedó fijado por create_diagram: sigue resolviendo sin id.
    const res = await tools.get("add_node")!.handler({ name: "Otro", type: "Sistema Externo" });
    expect(res.isError).toBeUndefined();
  });
});

/**
 * Organizaciones (feature 008). Lo que se prueba es el AISLAMIENTO: que un diagrama de
 * otra organización no aparezca por ninguna puerta —ni listando, ni resolviendo un id—
 * y que un workspace sin organizaciones siga comportándose como antes.
 */
describe("organizaciones · E", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-org-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  const toolsDe = (defaultOrg?: string) => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws, defaultOrg });
    return tools;
  };
  const crear = async (tools: any, name: string) => {
    const txt = (await tools.get("create_diagram")!.handler({ name, notation: "ddd" })).content[0].text;
    return /diagramId="([^"]+)"/.exec(txt)![1];
  };

  it("E1 · sin organizaciones el workspace se comporta como antes (carpeta plana)", async () => {
    const tools = toolsDe();
    const id = await crear(tools, "Suelto");
    expect(await fs.readFile(path.join(ws, ".processflow", "diagrams", `${id}.json`), "utf8")).toBeTruthy();
    expect((await tools.get("list_diagrams")!.handler({ names: false, limit: 40 })).content[0].text).toContain(id);
  });

  it("E2 · create_org crea la carpeta, la fija, y lo nuevo nace adentro", async () => {
    const tools = toolsDe();
    const creada = (await tools.get("create_org")!.handler({ name: "Acme Salud" })).content[0].text;
    expect(creada).toContain("acme-salud");

    const id = await crear(tools, "Enrollment");
    await fs.access(path.join(ws, ".processflow", "orgs", "acme-salud", "diagrams", `${id}.json`));
    // El fijado sobrevive porque vive en disco, no en memoria (el HTTP es stateless).
    const activo = JSON.parse(await fs.readFile(path.join(ws, ".processflow", "active.json"), "utf8"));
    expect(activo.org).toBe("acme-salud");
  });

  it("E3 · list_diagrams NO ve los de otra organización, y con org=\"*\" los ve todos", async () => {
    const tools = toolsDe();
    const suelto = await crear(tools, "Suelto");
    await tools.get("create_org")!.handler({ name: "Acme" });
    const deAcme = await crear(tools, "Enrollment");
    await tools.get("create_org")!.handler({ name: "Contoso" });
    const deContoso = await crear(tools, "Onboarding");

    const enContoso = (await tools.get("list_diagrams")!.handler({ names: false, limit: 40 })).content[0].text;
    expect(enContoso).toContain(deContoso);
    expect(enContoso).not.toContain(deAcme);
    expect(enContoso).not.toContain(suelto);

    const todos = (await tools.get("list_diagrams")!.handler({ names: false, limit: 40, org: "*" })).content[0].text;
    for (const id of [suelto, deAcme, deContoso]) expect(todos).toContain(id);
    expect(todos).toContain("[sin-org]");
  });

  it("E4 · los ids son únicos POR organización y el error dice dónde está el ajeno", async () => {
    const tools = toolsDe();
    await tools.get("create_org")!.handler({ name: "Acme" });
    const enAcme = await crear(tools, "Enrollment");
    await tools.get("create_org")!.handler({ name: "Contoso" });
    const enContoso = await crear(tools, "Enrollment");
    // Mismo nombre en dos orgs ⇒ mismo id: la unicidad es por carpeta, no global.
    expect(enContoso).toBe(enAcme);

    await tools.get("use_org")!.handler({ org: "acme" });
    const res = await tools.get("get_diagram")!.handler({ diagramId: "no-existe-aca" });
    expect(res.isError).toBe(true);
  });

  it("E5 · use_diagram/get_diagram de OTRA org no devuelve el contenido ajeno", async () => {
    const tools = toolsDe();
    await tools.get("create_org")!.handler({ name: "Acme" });
    const deAcme = await crear(tools, "Solo De Acme");
    await tools.get("create_org")!.handler({ name: "Contoso" });

    const res = await tools.get("use_diagram")!.handler({ diagramId: deAcme });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/No existe el diagrama/);
  });

  it("E6 · move_diagram mueve el archivo y lo saca de donde estaba", async () => {
    const tools = toolsDe();
    const suelto = await crear(tools, "Viajero");
    await tools.get("create_org")!.handler({ name: "Acme" });

    const movido = await tools.get("move_diagram")!.handler({ diagramId: suelto, org: "acme" });
    expect(movido.isError).toBeUndefined();
    await fs.access(path.join(ws, ".processflow", "orgs", "acme", "diagrams", `${suelto}.json`));
    await expect(fs.access(path.join(ws, ".processflow", "diagrams", `${suelto}.json`))).rejects.toBeTruthy();

    // Y de vuelta a la carpeta plana.
    await tools.get("move_diagram")!.handler({ diagramId: suelto });
    await fs.access(path.join(ws, ".processflow", "diagrams", `${suelto}.json`));
  });

  it("E7 · una organización inexistente falla con la lista de las que hay", async () => {
    const tools = toolsDe();
    await tools.get("create_org")!.handler({ name: "Acme" });
    const res = await tools.get("use_org")!.handler({ org: "otra" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("acme");
  });

  it("E8 · la org del servidor (--org) aísla sin que nadie llame use_org", async () => {
    const previo = toolsDe();
    await previo.get("create_org")!.handler({ name: "Acme" });
    const deAcme = await crear(previo, "Enrollment");
    await previo.get("use_org")!.handler({ clear: true });
    const suelto = await crear(previo, "Suelto");

    const tools = toolsDe("acme");
    const salida = (await tools.get("list_diagrams")!.handler({ names: false, limit: 40 })).content[0].text;
    expect(salida).toContain(deAcme);
    expect(salida).not.toContain(suelto);
  });

  it("E10 · delete_org SUELTA los diagramas a la carpeta plana, no los borra", async () => {
    const tools = toolsDe();
    await tools.get("create_org")!.handler({ name: "Acme" });
    const id = await crear(tools, "Enrollment");

    const res = await tools.get("delete_org")!.handler({ org: "acme" });
    expect(res.isError).toBeUndefined();
    // El diagrama sigue existiendo, en la carpeta plana.
    await fs.access(path.join(ws, ".processflow", "diagrams", `${id}.json`));
    await expect(fs.access(path.join(ws, ".processflow", "orgs", "acme"))).rejects.toBeTruthy();
    // Y el fijado no queda colgado: si no, TODA llamada siguiente fallaría.
    const activo = JSON.parse(await fs.readFile(path.join(ws, ".processflow", "active.json"), "utf8"));
    expect(activo.org).toBeUndefined();
  });

  it("E11 · delete_org se niega si al soltar pisaría un diagrama con el mismo id", async () => {
    const tools = toolsDe();
    const enPlana = await crear(tools, "Enrollment");
    await tools.get("create_org")!.handler({ name: "Acme" });
    const enOrg = await crear(tools, "Enrollment");
    expect(enOrg).toBe(enPlana);

    const res = await tools.get("delete_org")!.handler({ org: "acme" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(enOrg);
    // Nada se movió ni se borró: el borrado que se niega no deja a medias.
    await fs.access(path.join(ws, ".processflow", "orgs", "acme", "diagrams", `${enOrg}.json`));
  });

  it("E12 · rename_org cambia el nombre legible y NO el slug", async () => {
    const tools = toolsDe();
    await tools.get("create_org")!.handler({ name: "Acme" });
    const res = await tools.get("rename_org")!.handler({ org: "acme", name: "Acme Salud" });
    expect(res.isError).toBeUndefined();
    const meta = JSON.parse(
      await fs.readFile(path.join(ws, ".processflow", "orgs", "acme", "org.json"), "utf8")
    );
    expect(meta.nombre).toBe("Acme Salud");
    // La carpeta no se toca: renombrarla con diagramas adentro es cómo se pierde trabajo.
    await fs.access(path.join(ws, ".processflow", "orgs", "acme", "diagrams"));
  });

  it("E9 · list_orgs dice cuántos diagramas tiene cada una y cuál está activa", async () => {
    const tools = toolsDe();
    await tools.get("create_org")!.handler({ name: "Acme Salud" });
    await crear(tools, "Enrollment");
    const salida = (await tools.get("list_orgs")!.handler({})).content[0].text;
    expect(salida).toMatch(/acme-salud ← activa/);
    expect(salida).toMatch(/Acme Salud/);
    expect(salida).toMatch(/1 diagrama/);
  });
});

// -----------------------------------------------------------------------------
// Especificaciones por MCP y propiedades canónicas (#190)
// -----------------------------------------------------------------------------

describe("especificaciones por MCP", () => {
  /** Diagrama C4 mínimo con un contenedor desplegable. */
  async function diagramaC4(t: ReturnType<typeof toolsFor>) {
    const created = await t.textOf("create_diagram", { name: "Pólizas", notation: "c4" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_node", { diagramId: id, id: "api", name: "Enrollment API", type: "Contenedor" });
    await t.call("add_node", { diagramId: id, id: "db", name: "Policies DB", type: "Base de Datos" });
    await t.call("add_edge", { diagramId: id, from: "api", to: "db", label: "lee y escribe" });
    return id;
  }

  const spec = {
    featureName: "Alta de póliza",
    input: "el asesor da de alta sin llamar a soporte",
    stories: [
      {
        tipo: "entrada",
        ref: "db",
        hace: "recibe el alta del asesor",
        escenarios: [{ given: "asesor con sesión", when: "envía el alta", then: "la póliza queda vigente" }],
      },
    ],
    requirements: [{ texto: "El sistema MUST registrar el alta sin soporte" }],
    criteria: [{ texto: "99 % de las altas se resuelven en un intento" }],
  };

  it("las cuatro herramientas están registradas", () => {
    const { tools } = toolsFor();
    for (const n of ["set_element_spec", "get_element_spec", "spec_to_markdown", "review_specs"]) {
      expect(tools.has(n), n).toBe(true);
    }
  });

  it("escribe la spec, la lee de vuelta y la exporta a markdown", async () => {
    const t = toolsFor();
    const diagramId = await diagramaC4(t);

    const guardado = await t.textOf("set_element_spec", { diagramId, id: "api", spec });
    expect(guardado).toContain("1 paso(s)");

    const leido = await t.textOf("get_element_spec", { diagramId, id: "api" });
    expect(JSON.parse(leido).featureName).toBe("Alta de póliza");

    const md = await t.textOf("spec_to_markdown", { diagramId, id: "api" });
    expect(md).toContain("# Feature Specification: Alta de póliza");
    expect(md).toContain("**Given** asesor con sesión");
    expect(md).toContain("- **FR-001**:");
  });

  it("un elemento sin spec lo dice en vez de devolver un objeto vacío", async () => {
    const t = toolsFor();
    const diagramId = await diagramaC4(t);
    expect(await t.textOf("get_element_spec", { diagramId, id: "db" })).toContain("todavía no tiene");
    expect(await t.textOf("spec_to_markdown", { diagramId })).toContain("Ningún elemento");
  });

  it("un id inexistente falla nombrando los ids válidos", async () => {
    const t = toolsFor();
    const diagramId = await diagramaC4(t);
    const res = await t.call("set_element_spec", { diagramId, id: "nope", spec });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("api");
  });

  it("review_specs dice quién no tiene spec y qué falta", async () => {
    const t = toolsFor();
    const diagramId = await diagramaC4(t);
    await t.call("set_element_spec", {
      diagramId,
      id: "api",
      spec: { featureName: "Alta", requirements: [{ texto: "MUST registrar", needsClarification: true }] },
    });
    const rep = await t.textOf("review_specs", { diagramId });
    expect(rep).toContain("Policies DB");
    expect(rep).toMatch(/ningún criterio de éxito/);
    expect(rep).toContain("por aclarar");
  });

  it("la spec sobrevive el guardado en disco (ida y vuelta del modelo)", async () => {
    const t = toolsFor();
    const diagramId = await diagramaC4(t);
    await t.call("set_element_spec", { diagramId, id: "api", spec });
    const otra = toolsFor(); // otro registro de herramientas, mismo workspace
    expect(JSON.parse(await otra.textOf("get_element_spec", { diagramId, id: "api" })).featureName).toBe(
      "Alta de póliza"
    );
  });
});

describe("propiedades canónicas: el freno de repo y puerto (#190)", () => {
  async function c4ConContenedor(t: ReturnType<typeof toolsFor>) {
    const created = await t.textOf("create_diagram", { name: "Servicios", notation: "c4" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_node", { diagramId: id, id: "api", name: "Enrollment API", type: "Contenedor" });
    await t.call("add_node", { diagramId: id, id: "web", name: "Portal", type: "Contenedor" });
    await t.call("add_edge", { diagramId: id, from: "web", to: "api", label: "consume" });
    return id;
  }

  it("validate_diagram FALLA nombrando el elemento y la propiedad que falta", async () => {
    const t = toolsFor();
    const diagramId = await c4ConContenedor(t);
    const out = await t.textOf("validate_diagram", { diagramId });
    expect(out).toContain("Enrollment API");
    expect(out).toContain("repo");
    expect(out).toContain("puerto");
  });

  it("con repo y puerto declarados, deja de reclamarlos", async () => {
    const t = toolsFor();
    const diagramId = await c4ConContenedor(t);
    for (const id of ["api", "web"]) {
      await t.call("update_element", {
        diagramId,
        id,
        metadata: [
          { clave: "repo", valor: `https://github.com/acme/${id}`, tipo: "url" },
          { clave: "puerto", valor: "8080", tipo: "numero" },
        ],
      });
    }
    const out = await t.textOf("validate_diagram", { diagramId });
    expect(out).not.toContain("no declara");
  });

  it("«pendiente» vale como declaración consciente", async () => {
    const t = toolsFor();
    const diagramId = await c4ConContenedor(t);
    for (const id of ["api", "web"]) {
      await t.call("update_element", {
        diagramId,
        id,
        metadata: [
          { clave: "repo", valor: "pendiente" },
          { clave: "puerto", valor: "pendiente" },
        ],
      });
    }
    expect(await t.textOf("validate_diagram", { diagramId })).not.toContain("no declara");
  });

  it("un diagrama de dominio (DDD) no se le exige repositorio", async () => {
    const t = toolsFor();
    const created = await t.textOf("create_diagram", { name: "Ventas", notation: "ddd" });
    const diagramId = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_container", { diagramId, name: "Cobros", type: "Contexto Delimitado" });
    await t.call("add_node", { diagramId, id: "c1", name: "Cobrar cuota", type: tipo("ddd", "command"), container: "Cobros" });
    await t.call("add_node", { diagramId, id: "e1", name: "Cuota cobrada", type: tipo("ddd", "event"), container: "Cobros" });
    await t.call("add_edge", { diagramId, from: "c1", to: "e1", label: "produce" });
    expect(await t.textOf("validate_diagram", { diagramId })).not.toContain("no declara");
  });

  it("review_diagram explica los huecos y avisa de los alias", async () => {
    const t = toolsFor();
    const diagramId = await c4ConContenedor(t);
    await t.call("update_element", {
      diagramId,
      id: "api",
      metadata: [{ clave: "repositorio", valor: "https://github.com/acme/api", tipo: "url" }],
    });
    const out = await t.textOf("review_diagram", { diagramId });
    expect(out).toContain("Propiedades por completar");
    expect(out).toContain("repositorio");
    expect(out).toContain("→");
  });
});

describe("documentos fuente · la evidencia viaja con el diagrama (feature 012)", () => {
  /** Diagrama con un nodo que cita un documento, y el documento adjunto. */
  async function conDocumento(t: ReturnType<typeof toolsFor>, adjuntar = true) {
    const created = await t.textOf("create_diagram", { name: "Pagos", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(created)![1];
    await t.call("add_node", {
      diagramId: id,
      name: "Cobrar",
      type: tipo("ddd", "command"),
      source: "docs/pagos.md:3",
    });
    if (adjuntar)
      await t.call("attach_source", {
        diagramId: id,
        name: "docs/pagos.md",
        text: ["# Pagos", "", "El cobro se hace con tarjeta.", "", "Sin confirmar."].join("\n"),
        origin: "PDF del cliente",
      });
    return id;
  }

  it("adjunta el documento y dice cómo citarlo", async () => {
    const t = toolsFor();
    const id = await conDocumento(t, false);
    const out = await t.textOf("attach_source", { diagramId: id, name: "docs/pagos.md", text: "línea\notra" });
    expect(out).toContain("2 líneas");
    expect(out).toContain('source: "docs/pagos.md:<línea>');
  });

  it("un documento sin texto no se adjunta", async () => {
    const t = toolsFor();
    const id = await conDocumento(t, false);
    const res = await t.call("attach_source", { diagramId: id, name: "a.md", text: "   " });
    expect(res.isError).toBe(true);
  });

  it("list_sources no devuelve el contenido, y sin documentos dice qué falta", async () => {
    const t = toolsFor();
    const id = await conDocumento(t);
    const con = await t.textOf("list_sources", { diagramId: id });
    expect(con).toContain("docs/pagos.md");
    expect(con).toContain("PDF del cliente");
    expect(con).not.toContain("tarjeta");

    const id2 = await conDocumento(t, false);
    expect(await t.textOf("list_sources", { diagramId: id2 })).toContain("attach_source");
  });

  it("read_source devuelve el rango pedido; un documento que no está, error accionable", async () => {
    const t = toolsFor();
    const id = await conDocumento(t);
    expect(await t.textOf("read_source", { diagramId: id, name: "docs/pagos.md", from: 3, to: 3 })).toContain(
      "El cobro se hace con tarjeta."
    );
    const res = await t.call("read_source", { diagramId: id, name: "otro.md" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("docs/pagos.md");
  });

  it("adjuntar dos veces el mismo nombre reemplaza, no duplica", async () => {
    const t = toolsFor();
    const id = await conDocumento(t);
    await t.call("attach_source", { diagramId: id, name: "docs/pagos.md", text: "versión nueva" });
    const inv = await t.textOf("list_sources", { diagramId: id });
    expect(inv.split("\n").filter((l) => l.includes("docs/pagos.md"))).toHaveLength(1);
    expect(await t.textOf("read_source", { diagramId: id, name: "docs/pagos.md" })).toContain("versión nueva");
  });

  it("quitar un documento no borra la caja que lo citaba", async () => {
    const t = toolsFor();
    const id = await conDocumento(t);
    expect(await t.textOf("remove_source", { diagramId: id, name: "docs/pagos.md" })).toContain("Quedan 0");
    const res = await t.call("remove_source", { diagramId: id, name: "docs/pagos.md" });
    expect(res.isError).toBe(true);
    expect(await t.textOf("get_diagram", { diagramId: id })).toContain("Cobrar");
  });

  it("review_diagram avisa de la cita cuyo documento NO está adjunto", async () => {
    const t = toolsFor();
    const sinDoc = await conDocumento(t, false);
    expect(await t.textOf("validate_diagram", { diagramId: sinDoc })).toContain("FUENTE-SIN-ADJUNTAR");
    const conDoc = await conDocumento(t);
    expect(await t.textOf("validate_diagram", { diagramId: conDoc })).not.toContain("FUENTE-SIN-ADJUNTAR");
  });

  it("el documento viaja al proyecto que se exporta a la app", async () => {
    let exportado: any = null;
    const t = toolsFor({ exportToApp: async (_n: string, graph: unknown) => ((exportado = graph), true) });
    const id = await conDocumento(t);
    await t.call("export_to_app", { diagramId: id });
    expect(exportado?.source_docs?.[0]?.nombre).toBe("docs/pagos.md");
    expect(exportado?.source_docs?.[0]?.texto).toContain("tarjeta");
  });
});

describe("ninguna herramienta prometida puede faltar (#286)", () => {
  /**
   * El incidente: `describe_notation` le nombraba `add_fragment` al agente y la
   * herramienta nunca se había registrado. Prometerle al modelo algo que no
   * existe es peor que no mencionarlo — lo va a intentar usar y va a fallar sin
   * entender por qué. Este test es el mecanismo: barre TODAS las descripciones
   * registradas buscando nombres con forma de herramienta y exige que existan.
   */
  it("toda herramienta citada en una descripción está registrada", () => {
    // Se levanta en MODO APP: varias herramientas sólo existen ahí
    // (`export_as_view`, `get_app_state`…), y comparar contra un servidor sin
    // ellas acusaría como faltantes cosas que sí están.
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      readApp: async () => null as never,
      exportToApp: async () => true,
      exportViewToApp: async () => true,
      getAppState: async () => ({}) as never,
      actOnApp: async () => ({}) as never,
      exportMermaidToApp: async () => true,
    } as never);
    const registradas = new Set(tools.keys());

    // Nombres con forma de herramienta MCP dentro de los textos que lee el
    // agente: `add_node`, `use_diagram`… Se buscan entre comillas invertidas o
    // seguidos de `(`, que es como se citan en este archivo.
    const citadas = new Set<string>();
    for (const { def } of tools.values()) {
      const textos = [def?.description ?? "", ...Object.values(def?.inputSchema ?? {}).map(() => "")];
      for (const t of textos) {
        for (const m of String(t).matchAll(/\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\s*\(|`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g)) {
          const nombre = m[1] ?? m[2];
          if (nombre) citadas.add(nombre);
        }
      }
    }

    // Sólo interesan las que SE PARECEN a herramientas nuestras: los nombres
    // citados que ya existen validan el barrido, y los que no, se acusan.
    const sospechosas = [...citadas].filter(
      (n) => !registradas.has(n) && [...registradas].some((r) => r.split("_")[0] === n.split("_")[0])
    );
    expect(sospechosas).toEqual([]);
    // Y el barrido tiene que estar viendo algo, o el test pasaría vacío.
    expect([...citadas].some((n) => registradas.has(n))).toBe(true);
  });

  it("add_fragment existe y exige un operador válido", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x" });
    expect(tools.has("add_fragment")).toBe(true);
    expect(tools.get("add_fragment")!.def.description).toMatch(/loop/);
  });
});

describe("registerProcessflowTools · herramientas que editan la vista abierta (015, #336)", () => {
  const conApp = () => {
    const { server, tools } = fakeServer();
    const pedidos: any[] = [];
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      actOnApp: async (request) => {
        pedidos.push(request);
        return { ok: true, message: "hecho" };
      },
    });
    return { tools, pedidos };
  };

  it("no se registran sin `actOnApp`: sin app no hay vista que editar", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x" });
    expect(tools.has("add_view_element")).toBe(false);
    expect(tools.has("set_view_graph")).toBe(false);
  });

  it("cada herramienta traduce sus argumentos a la acción de la app", async () => {
    const { tools, pedidos } = conApp();

    await tools.get("add_view_element")!.handler({ name: "Ana", type: "Persona", view: "Pagos" });
    await tools.get("update_view_element")!.handler({ name: "Ana", newName: "Ana Gómez" });
    await tools.get("remove_view_element")!.handler({ name: "Ana" });
    await tools.get("add_view_edge")!.handler({ from: "Ana", to: "Web", label: "usa" });
    await tools.get("update_view_edge")!.handler({ from: "Ana", to: "Web", invert: true });
    await tools.get("remove_view_edge")!.handler({ from: "Ana", to: "Web" });

    expect(pedidos.map((p) => p.kind)).toEqual([
      "add-element",
      "update-element",
      "remove-element",
      "add-edge",
      "update-edge",
      "remove-edge",
    ]);
    expect(pedidos[0]).toMatchObject({ name: "Ana", type: "Persona", view: "Pagos" });
    // Sin `view`, la acción no nombra vista: el destino lo decide la app (la abierta).
    expect(pedidos[1].view).toBeUndefined();
    expect(pedidos[4]).toMatchObject({ invert: true });
  });

  // Feature 019: el contrato de la caja se escribe donde el humano la ve.
  // #462: el chat de la ficha llega con `?focus=<id>` y sólo puede tocar ESA caja.
  it("con alcance, `set_view_element_spec` sólo escribe la caja abierta y `get_view` no importa", async () => {
    const { server, tools } = fakeServer();
    const pedidos: any[] = [];
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      focusScope: "mq",
      actOnApp: async (request) => {
        pedidos.push(request);
        return { ok: true, message: "hecho" };
      },
      readApp: async () => ({ ok: false, error: "no debería leerse" }) as any,
    });
    const spec = { requirements: [{ texto: "x" }] };
    const otra = await tools.get("set_view_element_spec")!.handler({ name: "API de Pagos", spec });
    expect(otra.isError).toBe(true);
    expect(otra.content[0].text).toMatch(/sólo puede escribir la spec de la caja abierta \(id "mq"\)/);
    const conVista = await tools.get("set_view_element_spec")!.handler({ name: "mq", spec, view: "Otra" });
    expect(conVista.isError).toBe(true);
    expect(pedidos).toEqual([]);
    const ok = await tools.get("set_view_element_spec")!.handler({ name: "mq", spec, merge: true });
    expect(ok.isError).toBeUndefined();
    expect(pedidos[0]).toMatchObject({ kind: "set-spec", name: "mq" });

    const importar = await tools.get("get_view")!.handler({ name: "Modelo", importAs: true });
    expect(importar.isError).toBe(true);
    expect(importar.content[0].text).toMatch(/no puede crear diagramas en el workspace/);
  });

  it("sin alcance (agente externo en /mcp) no cambia nada: escribe cualquier caja", async () => {
    const { tools, pedidos } = conApp();
    const r = await tools.get("set_view_element_spec")!.handler({ name: "API de Pagos", spec: {}, view: "Pagos" });
    expect(r.isError).toBeUndefined();
    expect(pedidos[0]).toMatchObject({ name: "API de Pagos", view: "Pagos" });
  });

  it("`set_view_element_spec` traduce a la acción set-spec con merge y vista", async () => {
    const { tools, pedidos } = conApp();
    expect(tools.has("set_view_element_spec")).toBe(true);
    const res = await tools.get("set_view_element_spec")!.handler({
      name: "Pagar pedido",
      spec: { requirements: [{ texto: "Cobra en 500 ms" }] },
      merge: true,
      view: "Pagos",
    });
    expect(res.isError).toBeUndefined();
    expect(pedidos[0]).toMatchObject({
      kind: "set-spec",
      name: "Pagar pedido",
      merge: true,
      view: "Pagos",
      spec: { requirements: [{ texto: "Cobra en 500 ms" }] },
    });
  });

  it("`set_view_graph` recibe el grafo como JSON y rechaza el que no lo es", async () => {
    const { tools, pedidos } = conApp();
    const ok = await tools.get("set_view_graph")!.handler({ graph: '{"nombre_proyecto":"P"}' });
    expect(ok.isError).toBeUndefined();
    expect(pedidos[0]).toMatchObject({ kind: "set-graph", graph: { nombre_proyecto: "P" } });

    const mal = await tools.get("set_view_graph")!.handler({ graph: "{no es json" });
    expect(mal.isError).toBe(true);
    expect(mal.content[0].text).toContain("JSON");
  });

  it("el error de la app vuelve como error de la herramienta, no como éxito", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      actOnApp: async () => ({ ok: false, error: "No hay una vista abierta." }),
    });
    const res = await tools.get("add_view_element")!.handler({ name: "Ana", type: "Persona" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("No hay una vista abierta.");
  });
});

/* -------------------------------------------------------------------------- */
/* Adjuntos de la caja (feature 016, #364)                                     */
/* -------------------------------------------------------------------------- */

describe("adjuntos de una caja por MCP", () => {
  let ws = "";
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-docs-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  function toolsDe() {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    return tools;
  }
  async function diagramaConCaja(tools: Map<string, any>) {
    const creado = await tools.get("create_diagram")!.handler({ name: "Pagos", notation: "c4" });
    const id = /diagramId="([^"]+)"/.exec(creado.content[0].text)![1];
    await tools.get("add_node")!.handler({ diagramId: id, name: "Enrollment API", type: "Contenedor" });
    return id;
  }

  it("adjunta, lista, lee y quita — el ciclo completo", async () => {
    const tools = toolsDe();
    const id = await diagramaConCaja(tools);

    const adj = await tools.get("attach_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "pagos.yaml",
      text: "openapi: 3.0.0\npaths:\n  /pagos: {}",
    });
    expect(adj.isError).toBeUndefined();
    expect(adj.content[0].text).toContain("openapi");

    const idx = await tools.get("list_element_docs")!.handler({ diagramId: id, element: "Enrollment API" });
    expect(idx.content[0].text).toContain("pagos.yaml");
    // El índice NO trae el contenido: es lo que permite decidir qué pedir.
    expect(idx.content[0].text).not.toContain("/pagos");

    const leido = await tools.get("read_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "pagos.yaml",
      from: 1,
      to: 1,
    });
    expect(leido.content[0].text).toContain("openapi: 3.0.0");
    expect(leido.content[0].text).not.toContain("/pagos");

    const quitado = await tools.get("remove_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "pagos.yaml",
    });
    expect(quitado.content[0].text).toMatch(/Quedan 0/);
  });

  it("con `path` lee el archivo del disco de quien corre el agente", async () => {
    const tools = toolsDe();
    const id = await diagramaConCaja(tools);
    const ruta = path.join(ws, "contrato.yaml");
    await fs.writeFile(ruta, "openapi: 3.0.0\ninfo:\n  title: Pagos", "utf8");

    const res = await tools.get("attach_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "contrato.yaml",
      path: ruta,
    });
    expect(res.isError).toBeUndefined();
    const leido = await tools.get("read_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "contrato.yaml",
    });
    expect(leido.content[0].text).toContain("title: Pagos");
  });

  it("una ruta ilegible avisa y no deja el diagrama a medias", async () => {
    const tools = toolsDe();
    const id = await diagramaConCaja(tools);
    const res = await tools.get("attach_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "x.yaml",
      path: path.join(ws, "no-existe.yaml"),
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/text/);
  });

  it("una caja que no existe falla NOMBRANDO las que hay", async () => {
    const tools = toolsDe();
    const id = await diagramaConCaja(tools);
    const res = await tools.get("attach_element_doc")!.handler({
      diagramId: id,
      element: "Inventada",
      name: "x.md",
      text: "hola",
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("Enrollment API");
  });

  it("search_docs dice caja, adjunto y línea", async () => {
    const tools = toolsDe();
    const id = await diagramaConCaja(tools);
    await tools.get("attach_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "pagos.yaml",
      text: "linea uno\nregla de idempotencia\nfin",
    });
    const hit = await tools.get("search_docs")!.handler({ diagramId: id, term: "idempotencia" });
    expect(hit.content[0].text).toContain("Enrollment API");
    expect(hit.content[0].text).toContain('"pagos.yaml":2');

    const nada = await tools.get("search_docs")!.handler({ diagramId: id, term: "blockchain" });
    expect(nada.content[0].text).toMatch(/Ninguna coincidencia/);
  });

  it("get_element_spec trae el ÍNDICE del material y NUNCA su contenido (#365)", async () => {
    const tools = toolsDe();
    const id = await diagramaConCaja(tools);
    await tools.get("attach_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "pagos.yaml",
      text: "openapi: 3.0.0\nsecreto-del-contrato: si",
    });
    const nodo = /\((c4-[^)]+|[a-z0-9-]+)\)/;
    const idx = (await tools.get("list_element_docs")!.handler({ diagramId: id })).content[0].text;
    const elementId = nodo.exec(idx)![1];

    const res = await tools.get("get_element_spec")!.handler({ diagramId: id, id: elementId });
    expect(res.content[0].text).toContain("pagos.yaml");
    expect(res.content[0].text).toContain("read_element_doc");
    expect(res.content[0].text).not.toContain("secreto-del-contrato");
  });

  it("review_specs marca el desplegable sin material, sin bloquear (#365)", async () => {
    const tools = toolsDe();
    const id = await diagramaConCaja(tools);
    const antes = (await tools.get("review_specs")!.handler({ diagramId: id })).content[0].text;
    expect(antes).toMatch(/Sin material con el que construir/i);
    expect(antes).toContain("Enrollment API");

    await tools.get("attach_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "pagos.yaml",
      text: "openapi: 3.0.0",
    });
    const despues = (await tools.get("review_specs")!.handler({ diagramId: id })).content[0].text;
    expect(despues).not.toMatch(/Sin material con el que construir/i);
  });

  it("el material sobrevive el export: viaja dentro del proyecto", async () => {
    const tools = toolsDe();
    const id = await diagramaConCaja(tools);
    await tools.get("attach_element_doc")!.handler({
      diagramId: id,
      element: "Enrollment API",
      name: "pagos.yaml",
      text: "openapi: 3.0.0",
    });
    const out = path.join(ws, "proyecto.json");
    await tools.get("export_to_app")!.handler({ diagramId: id, outPath: out });
    const graph = JSON.parse(await fs.readFile(out, "utf8"));
    const todos = [...(graph.big_picture?.nodos ?? []), ...graph.agregados.flatMap((a: any) => a.nodos ?? [])];
    const caja = todos.find((n: any) => n.nombre === "Enrollment API");
    expect(caja.adjuntos[0].texto).toContain("openapi: 3.0.0");
  });
});

describe("organizaciones y proyectos desde el MCP (#534)", () => {
  const estadoApp = (over: Record<string, unknown> = {}) => ({
    projectName: null,
    counts: { containers: 0, nodes: 0, edges: 0 },
    views: [],
    viewsLimit: 50,
    projects: [],
    catalog: [],
    appOrg: undefined,
    updatedAt: "2026-10-10T10:00:00.000Z",
    ...over,
  });

  async function conDiseno(t: ReturnType<typeof toolsFor>) {
    const creado = await t.textOf("create_diagram", { name: "EMMA · Arquitectura", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(creado)![1];
    await t.call("add_node", { diagramId: id, name: "Pedido creado", type: tipo("ddd", "event") });
    return id;
  }

  it("criterio de aceptación: use_org + export_to_app(new) crea el proyecto EN esa organización y espera a la app", async () => {
    const pedidos: { req: any; op: any }[] = [];
    const t = toolsFor({
      exportToApp: async () => true,
      getAppState: () => estadoApp(),
      actOnApp: async (req: any, op: any) => {
        pedidos.push({ req, op });
        return { ok: true, message: `Proyecto "${req.name}" creado en la organización "${req.org}".` };
      },
    });
    await t.call("create_org", { name: "Proyecto Integrador" });
    await t.call("use_org", { org: "proyecto-integrador" });
    const id = await conDiseno(t);

    const out = await t.textOf("export_to_app", { diagramId: id, mode: "new" });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].req).toMatchObject({ kind: "export-project", mode: "new", org: "proyecto-integrador" });
    // Crear no es idempotente: un solo intento, o una app lenta lo duplicaría.
    expect(pedidos[0].op).toMatchObject({ intentos: 1 });
    expect(out).toContain('creado en la organización "proyecto-integrador"');
  });

  it("export_to_app con una organización que no existe no entrega nada", async () => {
    const pedidos: any[] = [];
    const t = toolsFor({
      exportToApp: async () => true,
      getAppState: () => estadoApp(),
      actOnApp: async (req: any) => (pedidos.push(req), { ok: true, message: "" }),
    });
    const id = await conDiseno(t);
    const r = await t.call("export_to_app", { diagramId: id, mode: "new", org: "no-existe" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/No existe la organización "no-existe"/);
    expect(pedidos).toHaveLength(0);
  });

  it("si la app no confirma, la respuesta lo dice (ya no es ✅ a ciegas)", async () => {
    const t = toolsFor({
      exportToApp: async () => true,
      getAppState: () => estadoApp(),
      actOnApp: async () => ({ ok: false, error: "La app no confirmó en 10000 ms." }),
    });
    const id = await conDiseno(t);
    const r = await t.call("export_to_app", { diagramId: id, mode: "new" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("no confirmó");
  });

  it("list_projects agrupa por organización con lo que trae la app", async () => {
    const t = toolsFor({
      readApp: async () => ({
        ok: true,
        project: "",
        kind: "projects",
        projects: [
          { name: "Seguros.json", org: "bupa", notation: "ddd", views: 2, activo: false },
          { name: "Suelto.json", org: null, notation: "bpmn", views: 0, activo: true },
        ],
      }),
    });
    const out = await t.textOf("list_projects");
    expect(out).toMatch(/Organización "bupa" \(1\)/);
    expect(out).toMatch(/Sin organización \(1\)[\s\S]*"Suelto" · bpmn · 0 vistas · ACTIVO/);
  });

  it("move/rename/delete_project viajan a la app y devuelven lo que pasó", async () => {
    const pedidos: any[] = [];
    const t = toolsFor({
      actOnApp: async (req: any) => (pedidos.push(req), { ok: true, message: `hecho ${req.kind}` }),
    });
    expect(await t.textOf("move_project", { project: "Seguros", org: "bupa" })).toContain("✅ hecho move-project");
    await t.call("move_project", { project: "Seguros", org: "" });
    await t.call("rename_project", { project: "Seguros", newName: "Seguros Bupa" });
    await t.call("delete_project", { project: "Seguros Bupa" });
    expect(pedidos).toEqual([
      { kind: "move-project", project: "Seguros", org: "bupa" },
      { kind: "move-project", project: "Seguros", org: null },
      { kind: "rename-project", project: "Seguros", newName: "Seguros Bupa" },
      { kind: "delete-project", project: "Seguros Bupa" },
    ]);
  });

  it("export_as_view con `project` distinto del activo no entrega nada", async () => {
    let entregas = 0;
    const t = toolsFor({
      exportViewToApp: async () => (entregas++, true),
      getAppState: () => estadoApp({ projectName: "Seguros", projectOrg: "bupa" }),
    });
    const id = await conDiseno(t);
    const r = await t.call("export_as_view", { diagramId: id, project: "Otro" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('El proyecto activo en la app es "Seguros" (la organización "bupa")');
    expect(entregas).toBe(0);
  });

  it("get_app_state dice la organización del MCP junto a la de la app", async () => {
    const t = toolsFor({ getAppState: () => estadoApp({ appOrg: "bupa" }) });
    await t.call("create_org", { name: "Proyecto Integrador" });
    await t.call("use_org", { org: "proyecto-integrador" });
    const out = await t.textOf("get_app_state");
    expect(out).toContain('el MCP tiene fijada la organización "proyecto-integrador"');
    expect(out).toMatch(/⚠️/);
  });
});

describe("delete_diagram y marcas de list_diagrams (#534)", () => {
  it("borra por id exacto, avisa lo que no existe y list_diagrams marca vacíos", async () => {
    const t = toolsFor();
    const creado = await t.textOf("create_diagram", { name: "Prueba vacía", notation: "ddd" });
    expect(creado).toContain("sin organización del workspace");
    const id = /diagramId="([^"]+)"/.exec(creado)![1];

    expect(await t.textOf("list_diagrams", { names: true })).toContain("[vacío]");

    const nada = await t.call("delete_diagram", { diagramId: "no-existe" });
    expect(nada.isError).toBe(true);
    expect(nada.content[0].text).toContain("No se borró nada");

    expect(await t.textOf("delete_diagram", { diagramId: id })).toContain(`Diagrama "${id}" (Prueba vacía) eliminado`);
    expect(await t.textOf("list_diagrams", { names: true })).not.toContain(id);
  });

  it("un id repetido en dos organizaciones exige `org`", async () => {
    const t = toolsFor();
    // Uno sin organización y otro en "bupa" (create_org deja fijada la nueva).
    await t.call("create_diagram", { name: "Mismo", notation: "ddd" });
    await t.call("create_org", { name: "Bupa" });
    await t.call("create_diagram", { name: "Mismo", notation: "ddd" });
    const r = await t.call("delete_diagram", { diagramId: "mismo" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/Pasá `org`/);
    expect(await t.textOf("delete_diagram", { diagramId: "mismo", org: "bupa" })).toContain("eliminado");
  });
});

describe("export_to_app espera a que el estado publicado refleje el proyecto (#534, P1)", () => {
  it("no responde hasta que get_app_state muestra el proyecto nuevo como activo", async () => {
    let lecturas = 0;
    let exportado = false;
    const estado = () => ({
      projectName: exportado && ++lecturas > 3 ? "EMMA · Arquitectura" : null,
      counts: { containers: 0, nodes: 0, edges: 0 },
      views: [],
      viewsLimit: 50,
      projects: [],
      updatedAt: "",
    });
    const t = toolsFor({
      exportToApp: async () => true,
      getAppState: estado,
      actOnApp: async () => ((exportado = true), { ok: true, message: 'Proyecto "EMMA · Arquitectura" creado sin organización.' }),
    });
    const creado = await t.textOf("create_diagram", { name: "EMMA · Arquitectura", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(creado)![1];
    await t.call("add_node", { diagramId: id, name: "Pedido creado", type: tipo("ddd", "event") });
    const out = await t.textOf("export_to_app", { diagramId: id, mode: "new" });
    // Respondió DESPUÉS de que el estado cambió: la siguiente lectura ya es coherente.
    expect(estado().projectName).toBe("EMMA · Arquitectura");
    expect(out).not.toMatch(/todavía no/);
  });

  it("si el estado no se actualiza a tiempo, lo dice en vez de callarlo", async () => {
    const t = toolsFor({
      exportToApp: async () => true,
      getAppState: () => ({ projectName: "Otro", counts: { containers: 0, nodes: 0, edges: 0 }, views: [], viewsLimit: 50, projects: [], updatedAt: "" }),
      actOnApp: async () => ({ ok: true, message: "creado" }),
      esperaEstadoMs: 200,
    });
    const creado = await t.textOf("create_diagram", { name: "Nuevo", notation: "ddd" });
    const id = /diagramId="([^"]+)"/.exec(creado)![1];
    await t.call("add_node", { diagramId: id, name: "Pedido creado", type: tipo("ddd", "event") });
    expect(await t.textOf("export_to_app", { diagramId: id, mode: "new" })).toMatch(/todavía no publicó/);
  });
});

// =============================================================================
// Secuencia UML por herramientas (#616)
// =============================================================================

describe("registerProcessflowTools · secuencia UML (#616)", () => {
  let ws: string;
  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), "pf-seq-"));
  });
  afterEach(async () => {
    await fs.rm(ws, { recursive: true, force: true });
  });

  it("add_container → add_message → add_fragment → export: columnas, orden y alt", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: ws });
    expect(tools.has("add_message")).toBe(true);
    expect(tools.has("move_message")).toBe(true);
    const guia = await tools.get("describe_notation")!.handler({ notation: "uml" });
    expect(guia.content[0].text).toMatch(/add_message/);
    const uml = getNotation("uml").elements;
    const linea = uml.find((e) => e.containerStyle === "lifeline")!.type;
    const fragmento = uml.find((e) => e.containerStyle === "fragment")!.type;

    const creado = await tools.get("create_diagram")!.handler({ name: "Enrolamiento", notation: "uml" });
    const id = /diagramId="([^"]+)"/.exec(creado.content[0].text)![1];
    const ids: string[] = [];
    for (const name of ["Motor", "BFF", "UserAPI"]) {
      const r = await tools.get("add_container")!.handler({ diagramId: id, name, type: linea });
      expect(r.isError).toBeUndefined();
      ids.push(/id=([^)]+)\)/.exec(r.content[0].text)![1]);
    }
    const [motor, bff, user] = ids;
    for (const [from, to, label] of [[motor, bff, "iniciar"], [bff, user, "buscar"], [bff, user, "crear"], [bff, motor, "ok"]]) {
      const r = await tools.get("add_message")!.handler({ diagramId: id, from, to, label, messageKind: label === "ok" ? "return" : undefined });
      expect(r.isError).toBeUndefined();
    }
    const fr = await tools.get("add_fragment")!.handler({ diagramId: id, name: "persona nueva", type: fragmento, op: "alt", from: 2, to: 3 });
    expect(fr.isError).toBeUndefined();
    const mov = await tools.get("move_message")!.handler({ diagramId: id, from: 3, to: 2 });
    expect(mov.isError).toBeUndefined();

    const val = await tools.get("validate_diagram")!.handler({ diagramId: id });
    expect(val.content[0].text).not.toMatch(/sin orden|no abarca/);

    const out = path.join(ws, "salida.json");
    await tools.get("export_to_app")!.handler({ diagramId: id, outPath: out });
    const graph = JSON.parse(await fs.readFile(out, "utf8"));
    const lineas = graph.agregados.filter((a: any) => a.tipo_contenedor === linea);
    expect(new Set(lineas.map((a: any) => a.y)).size).toBe(1);
    expect(new Set(lineas.map((a: any) => a.x)).size).toBe(3);
    const aristas = [...graph.big_picture.aristas, ...graph.politicas_inter_agregados, ...graph.agregados.flatMap((a: any) => a.aristas)];
    expect(aristas.map((a: any) => a.orden).sort()).toEqual([1, 2, 3, 4]);
    // Con #618 la etiqueta lleva el número de su orden.
    expect(aristas.find((a: any) => a.descripcion === "2. crear").orden).toBe(2);
    const alt = graph.agregados.find((a: any) => a.tipo_contenedor === fragmento);
    expect(alt.fragmentOp).toBe("alt");
  });
});

// #670: la vista como la ve el humano, en imagen, para el agente que diseña.
describe("registerProcessflowTools · get_view_image", () => {
  it("sin captureApp (modo stdio) no se registra", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x" });
    expect(tools.has("get_view_image")).toBe(false);
  });

  it("devuelve la imagen como contenido image, con el nombre de la vista", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      captureApp: async () => ({ ok: true, view: "Modelo", dataUrl: "data:image/png;base64,iVBORw0KGgo=" }),
    });
    const res = await tools.get("get_view_image")!.handler({});
    expect(res.isError).toBeFalsy();
    expect(res.content).toContainEqual({ type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" });
    expect(res.content.find((c: any) => c.type === "text").text).toContain('"Modelo"');
  });

  it("si la app no puede capturar, lo dice como error", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      captureApp: async () => ({ ok: false, error: "No hay ninguna vista de lienzo abierta." }),
    });
    const res = await tools.get("get_view_image")!.handler({});
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("No hay ninguna vista");
  });

  it("una respuesta que no es imagen no se pasa como tal", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      captureApp: async () => ({ ok: true, view: "Modelo", dataUrl: "basura" }),
    });
    const res = await tools.get("get_view_image")!.handler({});
    expect(res.isError).toBe(true);
  });
});

// Feature 029 (#780): el agente ve la ventana entera y tiene cursor propio.
describe("registerProcessflowTools · get_screen y point_at", () => {
  it("sin la app (modo stdio) no se registran", () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, { workspace: "/tmp/x" });
    expect(tools.has("get_screen")).toBe(false);
    expect(tools.has("point_at")).toBe(false);
  });

  it("get_screen devuelve la imagen de la ventana con su tamaño", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      captureScreen: async () => ({ ok: true, dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 1600, height: 1000 }),
    });
    const res = await tools.get("get_screen")!.handler({});
    expect(res.isError).toBeFalsy();
    expect(res.content).toContainEqual({ type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" });
    expect(res.content.find((c: any) => c.type === "text").text).toContain("1600×1000");
  });

  it("get_screen dice por qué no hay imagen, sin colgarse", async () => {
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      captureScreen: async () => ({ ok: false, error: "La app no está abierta." }),
    });
    const res = await tools.get("get_screen")!.handler({});
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("no está abierta");
  });

  it("point_at pide a la app mover el cursor, sin editar", async () => {
    const pedidos: any[] = [];
    const { server, tools } = fakeServer();
    registerProcessflowTools(server, {
      workspace: "/tmp/x",
      actOnApp: async (request) => {
        pedidos.push(request);
        return { ok: true, message: 'Cursor en "Pago".' };
      },
    });
    const res = await tools.get("point_at")!.handler({ element: "Pago", note: "voy a partirlo" });
    expect(res.isError).toBeFalsy();
    expect(pedidos).toEqual([{ kind: "point-at", element: "Pago", note: "voy a partirlo", hide: undefined, view: undefined }]);
  });
});

// 031 (#826): el agente de disposición, el trazo y la restauración viajan a la app.
describe("arrange_view con agente de disposición (031)", () => {
  const pedidos: any[] = [];
  const t = () =>
    toolsFor({
      readApp: async () => ({ ok: false, error: "no hace falta" }),
      actOnApp: async (req: any) => (pedidos.push(req), { ok: true, message: "hecho" }),
    });

  it("depth, round, laneOrder y routing llegan tal cual", async () => {
    pedidos.length = 0;
    await t().call("arrange_view", { depth: "design", round: 2, laneOrder: ["B", "A"], routing: "orthogonal" });
    expect(pedidos[0]).toMatchObject({ kind: "arrange", depth: "design", round: 2, laneOrder: ["B", "A"], routing: "orthogonal" });
  });

  it("#835: las propuestas de la revisión llegan tal cual", async () => {
    pedidos.length = 0;
    const proposals = [{ mover: "Claude API", juntoA: "Motor" }];
    await t().call("arrange_view", { depth: "design", proposals });
    expect(pedidos[0]).toMatchObject({ kind: "arrange", depth: "design", proposals });
  });

  it("el agente de disposición tiene el tiempo que usa y un solo intento (reintentar lo correría dos veces)", async () => {
    const opciones: any[] = [];
    const tools = toolsFor({
      readApp: async () => ({ ok: false, error: "no hace falta" }),
      actOnApp: async (_req: any, o: any) => (opciones.push(o), { ok: true, message: "hecho" }),
    });
    await tools.call("arrange_view", { depth: "design", round: 2 });
    expect(opciones[0]).toMatchObject({ intentos: 1 });
    expect(opciones[0].timeoutMs).toBeGreaterThan(PRESUPUESTO_DISENO_MS * 2);
    await tools.call("arrange_view", {});
    expect(opciones[1]).toBeUndefined();
  });

  it("restore se parsea; un JSON roto se rechaza sin llegar a la app", async () => {
    pedidos.length = 0;
    await t().call("arrange_view", { restore: JSON.stringify({ nombre_proyecto: "P" }) });
    expect(pedidos[0].restore).toEqual({ nombre_proyecto: "P" });
    const r = await t().call("arrange_view", { restore: "{roto" });
    expect(r.isError).toBe(true);
    expect(pedidos).toHaveLength(1);
  });
});
