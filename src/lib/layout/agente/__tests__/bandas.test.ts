/**
 * #841: en un C4 real el grupo de servicios compartidos quedó seis franjas
 * arriba de lo que conecta y ningún movimiento de cajas acorta esas líneas.
 * Una persona mueve la franja entera.
 */
import { describe, expect, it } from "vitest";
import { addContainer, addNode, emptyDiagram, type DiagramModel } from "../../../mcp/diagram-builder";
import { bandas, moverBanda } from "../bandas";

function modelo(geo: Record<string, [number, number, number, number, string?]>): DiagramModel {
  let m = emptyDiagram({ nombre_proyecto: "P", notation: "c4" });
  for (const [n, g] of Object.entries(geo)) if (!g[4]) m = addContainer(m, { nombre: n, tipo_elemento: "Límite de Sistema" }).model;
  for (const [n, g] of Object.entries(geo)) if (g[4]) m = addNode(m, { id: n, nombre: n, tipo_elemento: "Componente", container: g[4] }).model;
  return { ...m, nodes: m.nodes.map((n) => { const g = geo[n.nombre]; return { ...n, x: g[0], y: g[1], width: g[2], height: g[3] }; }) };
}
const y = (m: DiagramModel, n: string) => m.nodes.find((x) => x.nombre === n)!.y!;

describe("bandas (#841)", () => {
  const m0 = modelo({
    A: [0, 0, 500, 200],
    B: [0, 260, 500, 100],
    C: [0, 420, 500, 300],
    x1: [20, 60, 100, 50, "A"],
    x3: [20, 500, 100, 50, "C"],
  });

  it("reconoce los grupos apilados en franjas, de arriba abajo", () => {
    expect(bandas(m0).map((n) => n.nombre)).toEqual(["A", "B", "C"]);
  });

  it("no hay franjas si dos grupos comparten altura", () => {
    const lado = modelo({ A: [0, 0, 200, 200], B: [260, 0, 200, 200] });
    expect(bandas(lado)).toEqual([]);
  });

  it("lleva una franja a otra posición con sus cajas y reapila las demás sin encimar", () => {
    const m = moverBanda(m0, "A", 2);
    expect(bandas(m).map((n) => n.nombre)).toEqual(["B", "C", "A"]);
    expect(y(m, "B")).toBe(0);
    expect(y(m, "C")).toBe(160); // B mide 100 + el primer pasillo (60)
    expect(y(m, "A")).toBe(160 + 300 + 60); // C mide 300 + el segundo pasillo (60)
    expect(y(m, "x1") - y(m, "A")).toBe(60); // la caja viaja con su franja
    expect(y(m, "x3") - y(m, "C")).toBe(80);
  });
});
