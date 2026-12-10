/**
 * #841: tras «organizar mejor las líneas» un C4 real quedó con un grupo como
 * franja enorme y casi vacía y las cajas a medio lienzo de lo que conectan.
 * Compactar quita las franjas vacías sin cambiar qué está dentro de qué.
 */
import { describe, expect, it } from "vitest";
import { addContainer, addEdge, addNode, emptyDiagram, type DiagramModel } from "../../../mcp/diagram-builder";
import { compactar, PASILLO } from "../compactar";

type Geo = Record<string, [number, number, number?, number?]>;

function modelo(grupos: string[], nodos: [string, string?][], aristas: [string, string][], geo: Geo): DiagramModel {
  let m = emptyDiagram({ nombre_proyecto: "P", notation: "c4" });
  for (const g of grupos) m = addContainer(m, { nombre: g, tipo_elemento: "Límite de Sistema" }).model;
  for (const [id, en] of nodos) m = addNode(m, { id, nombre: id, tipo_elemento: "Componente", ...(en ? { container: en } : {}) }).model;
  for (const [fuente, destino] of aristas) m = addEdge(m, { fuente, destino });
  return {
    ...m,
    nodes: m.nodes.map((n) => {
      const g = geo[n.nombre] ?? geo[n.id];
      return g ? { ...n, x: g[0], y: g[1], width: g[2] ?? 100, height: g[3] ?? 50 } : n;
    }),
  };
}
const caja = (m: DiagramModel, nombre: string) => m.nodes.find((n) => n.nombre === nombre)!;
const dentro = (m: DiagramModel, hijo: string, grupo: string) => {
  const h = caja(m, hijo), g = caja(m, grupo);
  return h.x! >= g.x! && h.y! >= g.y! && h.x! + h.width! <= g.x! + g.width! && h.y! + h.height! <= g.y! + g.height!;
};

describe("compactar (#841)", () => {
  it("cierra el hueco entre dos cajas sueltas a un pasillo", () => {
    const m = compactar(modelo([], [["a"], ["b"]], [["a", "b"]], { a: [0, 0], b: [0, 900] }));
    expect(caja(m, "b").y! - (caja(m, "a").y! + 50)).toBe(PASILLO);
    expect(caja(m, "b").x).toBe(caja(m, "a").x);
  });

  it("achica el grupo vacío por dentro y lo que sigue debajo sube", () => {
    // G tiene dos cajas a 600 px una de otra; H está debajo de G.
    const m0 = modelo(["G", "H"], [["a", "G"], ["b", "G"], ["c", "H"]], [], {
      G: [0, 0, 400, 1000],
      a: [40, 60],
      b: [40, 700],
      H: [0, 1100, 400, 200],
      c: [40, 1160],
    });
    const m = compactar(m0);
    expect(caja(m, "G").height!).toBeLessThan(400);
    expect(caja(m, "H").y!).toBeLessThan(600);
    for (const [h, g] of [["a", "G"], ["b", "G"], ["c", "H"]]) expect(dentro(m, h, g)).toBe(true);
    // El orden no cambia: lo de arriba sigue arriba.
    expect(caja(m, "a").y!).toBeLessThan(caja(m, "b").y!);
    expect(caja(m, "G").y! + caja(m, "G").height!).toBeLessThan(caja(m, "H").y!);
  });

  it("también cierra columnas vacías", () => {
    const m = compactar(modelo([], [["a"], ["b"]], [], { a: [0, 0], b: [1500, 0] }));
    expect(caja(m, "b").x! - (caja(m, "a").x! + 100)).toBe(PASILLO);
  });

  it("no toca lo que ya está a un pasillo o menos", () => {
    const m0 = modelo([], [["a"], ["b"]], [], { a: [0, 0], b: [0, 80] });
    expect(compactar(m0).nodes.map((n) => [n.x, n.y])).toEqual(m0.nodes.map((n) => [n.x, n.y]));
  });

  it("corre los quiebres de las líneas con lo que movió", () => {
    let m0 = modelo([], [["a"], ["b"]], [["a", "b"]], { a: [0, 0], b: [0, 900] });
    m0 = { ...m0, edges: m0.edges.map((e) => ({ ...e, midpoints: [{ x: 50, y: 925 }], routing: "orthogonal" as const })) };
    const m = compactar(m0);
    expect(m.edges[0].midpoints![0].y).toBe(caja(m, "b").y! + 25);
  });
});
