import { describe, expect, it } from "vitest";
import { relayoutConMedida, toGraphData, fromGraphData } from "../../../mcp/diagram-builder";
import { applyViewEdit } from "../../../mcp/view-edit";
import { FIXTURES } from "../../__tests__/fixtures";
import type { GraphData } from "../../../types";
import { ordenarTrasEdicion, recorridoDeVistaNueva } from "../ordenar";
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

  it("mudar una caja a otro grupo la lleva ADENTRO de ese grupo, sin encimarla", () => {
    // Sin esto la caja quedaba donde estaba, afuera del grupo nuevo, y el lienzo
    // —que decide la pertenencia por geometría— la devolvía a su grupo viejo.
    const base = lienzo();
    const [origen, destino] = base.agregados!;
    const caja = origen.nodos![0];
    const r = applyViewEdit(base, { kind: "update-element", name: caja.nombre, container: destino.nombre_agregado }, notation);
    if (!r.ok) throw new Error(r.error);
    const o = ordenarTrasEdicion(base, r.graph, notation);
    const g = o.graph.agregados!.find((a) => a.nombre_agregado === destino.nombre_agregado)!;
    const movida = nodos(o.graph).find((n) => n.id === caja.id)!;
    expect(g.nodos!.some((n) => n.id === caja.id)).toBe(true);
    expect(movida.x!).toBeGreaterThanOrEqual(g.x!);
    expect(movida.y!).toBeGreaterThanOrEqual(g.y!);
    expect(movida.x! + (movida.width ?? 0)).toBeLessThanOrEqual(g.x! + g.width!);
    expect(movida.y! + (movida.height ?? 0)).toBeLessThanOrEqual(g.y! + g.height!);
    expect(medir(fromGraphData(o.graph, notation)).encimadas).toBe(0);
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

// #824: sobre una vista VACÍA el cursor no muestra «agregó X» de a uno (8 al
// azar): recorre la construcción, contenedor por contenedor, en orden de lectura.
describe("recorrido de construcción", () => {
  const vacia = (g: GraphData): GraphData => ({ ...g, big_picture: { ...g.big_picture!, nodos: [] }, agregados: [], relaciones: [] } as GraphData);

  it("una vista que estaba vacía se recorre por contenedor, con lo que armó en cada uno", () => {
    const final = lienzo();
    const o = ordenarTrasEdicion(vacia(final), final, notation);
    const contenedores = (final.agregados ?? []).map((a) => a.nombre_agregado);
    const notas = o.paradas.map((p) => p.note ?? "");
    for (const c of contenedores.slice(0, 6)) expect(notas.some((n) => n.includes(`«${c}»`))).toBe(true);
    expect(notas.every((n) => !n.startsWith("agregó «"))).toBe(true);
    // Cada parada de contenedor selecciona lo que armó ahí.
    expect(o.paradas[0].selectedIds.length).toBeGreaterThan(1);
  });

  it("el orden es de lectura: arriba antes que abajo", () => {
    const final = lienzo();
    const paradas = recorridoDeVistaNueva(final, notation);
    const ys = paradas.map((p) => p.pointer!.y);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1] - 1);
  });
});
