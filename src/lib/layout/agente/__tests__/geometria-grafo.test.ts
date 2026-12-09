/**
 * 031 (#826): Deshacer un reacomodo tiene que dejar la geometría EXACTA; con
 * `set_view_graph` la fusión conservaba la posición vigente de cada caja.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fromMermaid } from "../../../mcp/from-mermaid";
import { relayoutConMedida, toGraphData } from "../../../mcp/diagram-builder";
import { copiarGeometria, trazarVista } from "../geometria-grafo";
import type { GraphData } from "../../../types";

const mm = readFileSync(join(__dirname, "fixtures/agente-c4.mmd"), "utf8");
const modelo = fromMermaid(mm, ["c4"], { nombre: "Modelo" }).model;
const g0 = toGraphData(modelo);
const g1 = toGraphData(relayoutConMedida(modelo, { strategy: "grupos", ahora: () => 0 }).model);

/** La geometría de la vista, ordenada por identidad: el orden de los arreglos no es geometría. */
const geo = (g: GraphData) => {
  const orden = (xs: unknown[][]) => xs.map((x) => JSON.stringify(x)).sort();
  return JSON.stringify({
    n: orden([...(g.big_picture?.nodos ?? []), ...(g.agregados ?? []).flatMap((a) => a.nodos ?? [])].map((n) => [n.id, n.x, n.y, n.width, n.height])),
    c: orden((g.agregados ?? []).map((a) => [a.nombre_agregado, a.x, a.y, a.width, a.height])),
    e: orden([...(g.big_picture?.aristas ?? []), ...(g.agregados ?? []).flatMap((a) => a.aristas ?? [])].map((e) => [e.fuente, e.destino, e.midpoints, e.routing, e.geometriaAuto])),
  });
};

describe("copiarGeometria (031)", () => {
  it("SC-003: deja posiciones, tamaños y trazos idénticos a los de la fuente", () => {
    expect(geo(g1)).not.toBe(geo(g0));
    expect(geo(copiarGeometria(g1, g0))).toBe(geo(g0));
  });

  it("no toca la estructura ni lo que no es geometría", () => {
    const conSpec = { ...g1, notas: "del humano" };
    const r = copiarGeometria(conSpec, g0);
    expect(r.notas).toBe("del humano");
    expect(r.big_picture?.nodos?.map((n) => n.nombre)).toEqual(g1.big_picture?.nodos?.map((n) => n.nombre));
  });
});

describe("trazarVista (031)", () => {
  it("pone el trazo pedido en todas las relaciones", () => {
    const r = trazarVista(g1, "orthogonal");
    const todas = [...(r.graph.big_picture?.aristas ?? []), ...(r.graph.agregados ?? []).flatMap((a) => a.aristas ?? [])];
    expect(r.cambiadas).toBeGreaterThan(0);
    expect(todas.every((e) => e.routing === "orthogonal")).toBe(true);
  });

  it("suelta los quiebres automáticos y respeta los que puso una persona", () => {
    const base: GraphData = {
      ...g0,
      big_picture: {
        ...g0.big_picture!,
        aristas: [
          { fuente: "a", destino: "b", descripcion: "", midpoints: [{ x: 1, y: 1 }], geometriaAuto: true },
          { fuente: "b", destino: "c", descripcion: "", midpoints: [{ x: 2, y: 2 }] },
        ] as never,
      },
      agregados: [],
    };
    const [auto, manual] = trazarVista(base, "straight").graph.big_picture!.aristas!;
    expect(auto.midpoints).toBeUndefined();
    expect(manual.midpoints).toEqual([{ x: 2, y: 2 }]);
  });
});
