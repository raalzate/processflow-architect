/**
 * #837: Organizar → «Sugerir con IA» rehízo un diagrama real y lo dejó con 45
 * cruces donde había 13, sin avisar. Toda opción de Organizar se mide antes de
 * tocar el lienzo: la que empeora no se aplica.
 */
// El diagrama de referencia se reacomoda entero: bajo la cobertura del gate tarda más.
import { describe, expect, it } from "vitest";
import { addEdge, addNode, emptyDiagram, type DiagramModel } from "../../../mcp/diagram-builder";
import { arrangeGraphData } from "../../../mcp/arrange";
import { compararModelos } from "../comparar";
import { grafoDeReferencia } from "./fixtures/agente-c4";

function cerca(): DiagramModel {
  let m = emptyDiagram({ nombre_proyecto: "P", notation: "c4" });
  for (const id of ["a", "b", "c"]) m = addNode(m, { id, nombre: id.toUpperCase(), tipo_elemento: "Componente" }).model;
  m = addEdge(m, { fuente: "a", destino: "b" });
  m = addEdge(m, { fuente: "b", destino: "c" });
  const x: Record<string, number> = { a: 0, b: 200, c: 400 };
  return { ...m, nodes: m.nodes.map((n) => ({ ...n, x: x[n.id], y: 0, width: 120, height: 60 })) };
}

function conCLejos(): DiagramModel {
  const m = cerca();
  return { ...m, nodes: m.nodes.map((n) => (n.id === "c" ? { ...n, x: 3000, y: 2000 } : n)) };
}

describe("compararModelos (#837)", () => {
  it("la misma disposición no empeora", () => {
    const c = compararModelos(cerca(), cerca());
    expect(c.empeora).toBe(false);
    expect(c.despues.coste).toBe(c.antes.coste);
  });

  it("alejar una caja de lo que conecta empeora, y el resumen dice qué", () => {
    const c = compararModelos(cerca(), conCLejos());
    expect(c.empeora).toBe(true);
    expect(c.despues.coste).toBeGreaterThan(c.antes.coste);
    expect(c.resumen).toMatch(/largo/);
  });

  it("acercarla mejora", () => {
    expect(compararModelos(conCLejos(), cerca()).empeora).toBe(false);
  });
});

describe("arrangeGraphData mide lo que ve una persona (#837)", () => {
  it("rehacer el diagrama de referencia en flujo lo empeora", { timeout: 60_000 }, () => {
    const r = arrangeGraphData(grafoDeReferencia(), "c4", { strategy: "flujo" });
    expect(r.comparacion.empeora).toBe(true);
    expect(r.comparacion.despues.coste).toBeGreaterThan(r.comparacion.antes.coste);
  });

  it("agruparlo lo mejora", { timeout: 60_000 }, () => {
    const r = arrangeGraphData(grafoDeReferencia(), "c4", { strategy: "grupos" });
    expect(r.comparacion.empeora).toBe(false);
    expect(r.comparacion.despues.coste).toBeLessThan(r.comparacion.antes.coste);
  });
});
