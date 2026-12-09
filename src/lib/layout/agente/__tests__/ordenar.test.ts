import { describe, expect, it } from "vitest";
import { relayoutConMedida, toGraphData, fromGraphData } from "../../../mcp/diagram-builder";
import { applyViewEdit } from "../../../mcp/view-edit";
import { FIXTURES } from "../../__tests__/fixtures";
import type { GraphData } from "../../../types";
import { ordenarTrasEdicion } from "../ordenar";
import { medir } from "../geometria";

const fx = FIXTURES.find((f) => f.id === "cobranza-y-aplicacion-de-pagos")!;
const lienzo = (): GraphData => toGraphData(relayoutConMedida(fx.modelo(), { ahora: () => 0 }).model);
const nodos = (g: GraphData) => [...(g.big_picture?.nodos ?? []), ...(g.agregados ?? []).flatMap((a) => a.nodos ?? [])];
const notation = "bpmn" as const;

describe("ordenarTrasEdicion", () => {
  it("ubica una caja nueva sin posición sin encimarla ni mover lo del humano", () => {
    const base = lienzo();
    const banda = base.agregados![0];
    const tipo = banda.nodos![0].tipo_elemento;
    const r = applyViewEdit(base, { kind: "add-element", name: "Caja del agente", type: tipo, container: banda.nombre_agregado }, notation);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const o = ordenarTrasEdicion(base, r.graph, notation);

    const nueva = nodos(o.graph).find((n) => n.nombre === "Caja del agente")!;
    expect(typeof nueva.x).toBe("number");
    expect(medir(fromGraphData(o.graph, notation)).encimadas).toBe(0);
    const antes = new Map(nodos(base).map((n) => [n.id, n]));
    const quietas = nodos(o.graph).filter((n) => antes.has(n.id) && antes.get(n.id)!.x === n.x && antes.get(n.id)!.y === n.y);
    expect(quietas.length).toBe(antes.size);
    expect(o.paradas.some((p) => p.anchorId === nueva.id)).toBe(true);
  });

  it("no toca un lienzo cuando la edición no cambia geometría", () => {
    const base = lienzo();
    const primera = nodos(base)[0];
    const r = applyViewEdit(base, { kind: "update-element", name: primera.nombre, description: "otra" }, notation);
    if (!r.ok) throw new Error(r.error);
    const o = ordenarTrasEdicion(base, r.graph, notation);
    expect(o.movidas).toEqual([]);
    expect(o.graph).toBe(r.graph);
  });
});
