/**
 * Feature 031 (#826): el Constructor como agente de disposición. Con las frases
 * reales del reporte y el diagrama C4 de referencia (28 elementos, 41 relaciones).
 */
// Corre la disposición entera sobre el diagrama de referencia: bajo la
// instrumentación de cobertura del gate tarda varias veces más que en vivo.
import { describe, it, expect, vi } from "vitest";
import { AGENTE_C4 } from "@/lib/layout/agente/__tests__/fixtures/agente-c4";
import { runBuilderAgent, answerBuilderAgent, type BuilderAgentInput } from "@/lib/ai/builder-agent";
import { applyViewEdit } from "@/lib/mcp/view-edit";
import { fromMermaid } from "@/lib/mcp/from-mermaid";
import { fromGraphData, toGraphData } from "@/lib/mcp/diagram-builder";
import { medir } from "@/lib/layout/agente/geometria";
import { conTamanos } from "@/lib/layout/agente/ordenar";
import type { GraphData } from "@/lib/types";

const inicial = (): GraphData => toGraphData(fromMermaid(AGENTE_C4, ["c4"], { nombre: "Modelo" }).model);
const coste = (g: GraphData) => medir(conTamanos(fromGraphData(g, "c4"), "c4")).coste;
const geometria = (g: GraphData) =>
  JSON.stringify(
    [...(g.big_picture?.nodos ?? []), ...(g.agregados ?? []).flatMap((a) => [a as any, ...(a.nodos ?? [])])]
      .map((n: any) => [n.id ?? n.nombre_agregado, n.x, n.y, n.width, n.height])
      .sort()
  );
const trazos = (g: GraphData) =>
  [...(g.big_picture?.aristas ?? []), ...(g.agregados ?? []).flatMap((a) => a.aristas ?? [])].map((e) => e.routing ?? "");

function lienzo() {
  const estado = { graph: inicial() };
  const llamadas: { name: string; args: Record<string, unknown> }[] = [];
  const callTool = async (name: string, args: Record<string, unknown>) => {
    llamadas.push({ name, args });
    if (name === "get_app_state") return { ok: true, texto: "Proyecto activo (notación c4)." };
    if (name !== "arrange_view") return { ok: false, texto: `no esperada: ${name}` };
    const r = applyViewEdit(
      estado.graph,
      { kind: "arrange", ...(args as object), restore: args.restore ? JSON.parse(String(args.restore)) : undefined } as never,
      "c4"
    );
    if (!r.ok) return { ok: false, texto: r.error };
    estado.graph = r.graph;
    return { ok: true, texto: `✅ ${r.message}` };
  };
  return { estado, llamadas, callTool };
}

/** Las dependencias son dobles de prueba: se inspeccionan con `vi.fn`. */
type Entrada = BuilderAgentInput & { deps: Record<string, ReturnType<typeof vi.fn> & ((...a: never[]) => unknown)> };

function input(l: ReturnType<typeof lienzo>, message: string, extra: Record<string, unknown> = {}): Entrada {
  const entrada = {
    message,
    vistas: [{ id: "design", name: "Modelo", builtin: true }],
    notation: "c4",
    vista: { nombre: "Modelo", notation: "c4" as const, graph: l.estado.graph },
    mode: "remote" as const,
    deps: {
      listTools: async () => [],
      callTool: l.callTool,
      generate: vi.fn(),
      generarDiagrama: vi.fn(),
      refinarDiagrama: vi.fn(),
      clasificar: vi.fn(),
      responder: vi.fn(),
      cliDisponible: () => true,
      sugerirOrden: vi.fn().mockResolvedValue(["Caja de Cómputo", "Núcleo de Razonamiento", "Arnés de Control"]),
      ...extra,
    },
  };
  return entrada as unknown as Entrada;
}

describe("el Constructor diseña la disposición (031)", { timeout: 60_000 }, () => {
  it("«se cruzan líneas, evitar eso» corre el agente de disposición, no refinar", async () => {
    const l = lienzo();
    const antes = coste(l.estado.graph);
    const i = input(l, "estoy viendo que se cruzam lineas evitar eso");
    const r = await runBuilderAgent(i);

    expect(i.deps.refinarDiagrama).not.toHaveBeenCalled();
    expect(i.deps.generate).not.toHaveBeenCalled();
    expect(l.llamadas.find((c) => c.name === "arrange_view")?.args).toMatchObject({ depth: "design" });
    expect(coste(l.estado.graph)).toBeLessThan(antes * 0.6);
    expect(r.reply).toMatch(/cruces \d+→\d+/);
    // Cada hipótesis cerrada queda en el razonamiento, una por paso.
    const pasos = r.steps.map((s) => s.content);
    expect(pasos.some((p) => p.startsWith("✗ "))).toBe(true);
    expect(pasos.some((p) => p.startsWith("✓ "))).toBe(true);
    const ops = r.state.pregunta?.opciones.map((o) => o.accion) ?? [];
    expect(ops).toEqual(["conservar", "seguir-disposicion", "deshacer"]);
  });

  it("pide el orden de grupos a la IA y lo prueba como hipótesis", async () => {
    const l = lienzo();
    const i = input(l, "puedes mejorar las lineas y la geometria");
    const r = await runBuilderAgent(i);
    expect(i.deps.sugerirOrden).toHaveBeenCalledTimes(1);
    expect(l.llamadas.find((c) => c.name === "arrange_view")?.args.laneOrder).toEqual([
      "Caja de Cómputo",
      "Núcleo de Razonamiento",
      "Arnés de Control",
    ]);
    expect(r.steps.map((s) => s.content).join("\n")).toMatch(/orden de grupos sugerido/);
  });

  it("si la IA no puede sugerir el orden, sigue sin él y lo dice", async () => {
    const l = lienzo();
    const i = input(l, "hay muchos cruces", { sugerirOrden: vi.fn().mockRejectedValue(new Error("sin motor")) });
    const r = await runBuilderAgent(i);
    expect(r.steps.map((s) => s.content).join("\n")).toMatch(/sin el orden de grupos: sin motor/);
    expect(l.llamadas.some((c) => c.name === "arrange_view")).toBe(true);
  });

  it("«Seguir mejorando» corre otra ronda desde lo actual", async () => {
    const l = lienzo();
    const i = input(l, "hay muchos cruces");
    const r = await runBuilderAgent(i);
    const seguir = r.state.pregunta!.opciones.find((o) => o.accion === "seguir-disposicion")!;
    const r2 = await answerBuilderAgent(i, r.state, seguir.id);
    const rondas = l.llamadas.filter((c) => c.name === "arrange_view").map((c) => c.args.round);
    expect(rondas).toEqual([1, 2]);
    expect(r2.reply).toMatch(/hipótesis/);
  });

  it("«Deshacer» repone la geometría EXACTA, también después de varias rondas", async () => {
    const l = lienzo();
    const original = geometria(l.estado.graph);
    const i = input(l, "hay muchos cruces");
    const r = await runBuilderAgent(i);
    const seguir = r.state.pregunta!.opciones.find((o) => o.accion === "seguir-disposicion")!;
    const r2 = await answerBuilderAgent(i, r.state, seguir.id);
    const estado = r2.state.pregunta ? r2.state : r.state;
    const deshacer = estado.pregunta!.opciones.find((o) => o.accion === "deshacer")!;
    await answerBuilderAgent(i, estado, deshacer.id);
    expect(geometria(l.estado.graph)).toBe(original);
  });

  it("«poné las líneas escalonadas» cambia el trazo de toda la vista, y se deshace", async () => {
    const l = lienzo();
    const previos = trazos(l.estado.graph);
    const i = input(l, "pone las lineas escalonadas");
    const r = await runBuilderAgent(i);
    expect(l.llamadas.find((c) => c.name === "arrange_view")?.args).toMatchObject({ routing: "orthogonal" });
    expect(trazos(l.estado.graph).every((t) => t === "orthogonal")).toBe(true);
    expect(r.reply).toMatch(/escalonadas/);
    const deshacer = r.state.pregunta!.opciones.find((o) => o.accion === "deshacer")!;
    await answerBuilderAgent(i, r.state, deshacer.id);
    expect(trazos(l.estado.graph)).toEqual(previos);
  });
});
